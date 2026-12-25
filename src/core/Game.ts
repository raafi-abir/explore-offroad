import * as THREE from 'three';
import {
  WEATHER_LABELS,
  type EnvironmentId,
  type GameScreen,
  type GameSettings,
  type VehicleId,
  type WeatherType,
} from '../config/GameConfig';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { createInitialGameState, type GameState } from './GameState';
import { SceneManager } from './SceneManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { SurfaceManager } from '../physics/SurfaceManager';
import { CollisionManager } from '../physics/CollisionManager';
import { Renderer } from '../rendering/Renderer';
import { Lighting } from '../rendering/Lighting';
import { AtmosphereSystem } from '../rendering/AtmosphereSystem';
import { Materials } from '../rendering/Materials';
import { QualityManager } from '../rendering/QualityManager';
import { WorldManager } from '../world/WorldManager';
import { WeatherSystem } from '../world/WeatherSystem';
import { Vehicle } from '../vehicles/Vehicle';
import { VehicleController } from '../vehicles/VehicleController';
import { VEHICLE_CONFIGS } from '../vehicles/VehicleConfig';
import { VehicleFactory } from '../vehicles/VehicleFactory';
import { VehicleDamage, type DamageSnapshot } from '../vehicles/VehicleDamage';
import { applyVisualDamageToRig } from '../vehicles/VehicleDamageVisuals';
import { RecoveryAnchorRegistry, type RecoveryAnchor } from '../vehicles/RecoveryAnchors';
import { TIRE_PROFILES, PRESSURE_PRESET_LABELS } from '../vehicles/TireConfig';
import {
  applyPressurePreset,
  purchaseOrSelectTire,
  purchaseUpgrade,
  setAxlePressure,
  UPGRADE_CATALOG,
} from '../vehicles/UpgradeSystem';
import { AudioManager } from '../audio/AudioManager';
import { CameraManager } from '../camera/CameraManager';
import { InputManager } from '../controls/InputManager';
import { SaveManager } from '../gameplay/SaveManager';
import { ProgressionManager } from '../gameplay/ProgressionManager';
import { RecoverySystem } from '../gameplay/RecoverySystem';
import { CheckpointManager } from '../gameplay/CheckpointManager';
import { MissionManager, type MissionDefinition } from '../gameplay/MissionManager';
import { MainMenu } from '../ui/MainMenu';
import { Garage, type RecoveryEquipmentSnapshot } from '../ui/Garage';
import { HUD } from '../ui/HUD';
import { MissionUI } from '../ui/MissionUI';
import { Settings } from '../ui/Settings';

const _vPos = new THREE.Vector3();
const _vQuat = new THREE.Quaternion();
const _vFwd = new THREE.Vector3();
const WEATHER_ORDER: WeatherType[] = ['clear', 'cloudy', 'light_rain', 'heavy_rain', 'fog', 'mist'];

/**
 * Top-level OFFROAD game runtime. Completely independent of React so the
 * real-time physics and rendering loops never trigger UI framework re-renders.
 */
export class Game {
  private readonly events = new EventBus();
  private readonly state: GameState = createInitialGameState();
  private readonly sceneManager = new SceneManager();
  private readonly physics = new PhysicsWorld();
  private readonly surfaces = new SurfaceManager();
  private readonly collisions = new CollisionManager(this.events);
  private readonly input = new InputManager();
  private readonly controller = new VehicleController();
  private readonly audio = new AudioManager();
  private readonly recovery = new RecoverySystem();
  private readonly checkpoints = new CheckpointManager();
  private readonly missions = new MissionManager();
  private readonly weather = new WeatherSystem();
  private readonly atmosphere = new AtmosphereSystem();
  private readonly progression: ProgressionManager;

  private renderer!: Renderer;
  private lighting!: Lighting;
  private quality!: QualityManager;
  private world!: WorldManager;
  private cameraManager!: CameraManager;
  private loop!: GameLoop;

  private vehicle: Vehicle | null = null;
  private garagePreviewMesh: THREE.Group | null = null;
  private garageStageOrigin = new THREE.Vector3(0, -140, 0);
  private vehicleCustDirty = false;
  private manualHeadlights: boolean | null = null;
  private prevEngineStalled = false;
  private damageSnapshots: Partial<Record<VehicleId, DamageSnapshot>> = {};
  private recoverySnapshots: Partial<Record<VehicleId, RecoveryEquipmentSnapshot>> = {};
  private winchMode = false;
  private winchTargetAnchor: RecoveryAnchor | null = null;
  private winchTargetValid = false;
  private winchTargetDist = 0;
  private winchCandidateIdx = 0;
  private readonly winchAnchorScratch: RecoveryAnchor[] = [];
  private readonly winchNearbyScratch: RecoveryAnchor[] = [];

  private mainMenu!: MainMenu;
  private garageUI!: Garage;
  private hud!: HUD;
  private missionUI!: MissionUI;
  private settingsUI!: Settings;
  private loadingEl!: HTMLDivElement;

  private elapsedSec = 0;
  private lastHudSync = 0;
  private physicsMsAcc = 0.6;
  private renderMsLast = 4.0;
  private returnScreenFromSettings: GameScreen = 'title';
  private settingsModalMode: 'settings' | 'pause' = 'settings';
  private disposed = false;

  constructor(private readonly canvasHost: HTMLElement, private readonly uiHost: HTMLElement) {
    this.progression = new ProgressionManager(this.state);
    this.loadSavedState();
  }

  private loadSavedState(): void {
    const saved = SaveManager.load();
    this.state.vehicleId = saved.selectedVehicle;
    this.state.garagePreviewVehicleId = saved.selectedVehicle;
    this.state.unlockedVehicles = saved.unlockedVehicles;
    this.state.environmentId = saved.selectedEnvironment;
    this.state.credits = saved.credits;
    this.state.completedMissions = saved.completedMissions;
    this.state.discoveredCheckpoints = saved.discoveredCheckpoints;
    this.state.customizations = saved.customizations;
    this.state.builds = saved.builds;
    this.state.settings = saved.settings;
  }

  private setLoadingStatus(label: string, progress: number): void {
    const bar = this.loadingEl.querySelector<HTMLElement>('#ld-bar');
    const txt = this.loadingEl.querySelector<HTMLElement>('#ld-text');
    if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
    if (txt) txt.textContent = label;
  }

  async init(): Promise<void> {
    this.buildLoadingOverlay();

    if (!Renderer.isWebGLAvailable()) {
      this.setLoadingStatus('WebGL is required to run OFFROAD. Please enable hardware acceleration or use a modern browser.', 0);
      return;
    }

    this.setLoadingStatus('Initializing graphics engine...', 0.15);
    this.renderer = new Renderer(this.canvasHost);
    this.quality = new QualityManager(this.state.settings.quality, this.state.settings.autoQuality);
    this.renderer.setPixelRatioCap(this.quality.current.pixelRatioCap);

    // WebGL context loss guard
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.loop?.stop();
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.loop?.start();
    });

    const w = this.canvasHost.clientWidth || window.innerWidth;
    const h = this.canvasHost.clientHeight || window.innerHeight;
    this.cameraManager = new CameraManager(w / Math.max(1, h));
    this.renderer.bindResize((nw, nh) => this.cameraManager.setAspect(nw, nh));

    this.lighting = new Lighting(this.sceneManager.scene, this.renderer.instance, this.renderer.isSoftwareGl);
    this.lighting.setShadowMapSize(this.quality.current.shadowMapSize, this.state.settings.shadowsEnabled && this.quality.current.shadowsEnabled);

    this.setLoadingStatus('Initializing Rapier 3D physics...', 0.35);
    await this.physics.init();
    if (this.disposed) return;

    this.world = new WorldManager(
      this.sceneManager,
      this.physics,
      this.surfaces,
      this.state.settings.deformationQuality,
    );
    this.sceneManager.fxGroup.add(this.weather.group);
    this.sceneManager.missionGroup.add(this.checkpoints.group);

    this.buildGarageStage();
    this.buildUI();
    this.wireEvents();

    this.setLoadingStatus('Generating wilderness terrain...', 0.65);
    await this.nextFrame();
    this.loadEnvironment(this.state.environmentId);

    this.setLoadingStatus('Assembling vehicle chassis & suspension...', 0.85);
    await this.nextFrame();
    this.spawnVehicle(this.state.vehicleId);

    this.renderer.compile(this.sceneManager.scene, this.cameraManager.camera);
    this.setLoadingStatus('Ready', 1.0);
    await this.nextFrame();
    this.loadingEl.style.display = 'none';

    this.input.attach(this.canvasHost);
    this.setScreen('title');

    this.loop = new GameLoop(
      (dt) => this.fixedUpdate(dt),
      (alpha, frameDt) => this.renderFrame(alpha, frameDt),
      this.renderer.isSoftwareGl,
      () => this.renderer.getContext(),
    );
    this.loop.start();
  }

  private nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  private buildLoadingOverlay(): void {
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0e1012] text-[#f2f0ec] p-8';
    this.loadingEl.innerHTML = `
      <div class="font-display text-6xl font-bold tracking-[0.06em] mb-4">OFFROAD</div>
      <div class="w-64 h-1 bg-white/12 rounded overflow-hidden mb-3">
        <div id="ld-bar" class="h-full bg-[#f59e0b] transition-all duration-150" style="width: 8%"></div>
      </div>
      <div id="ld-text" class="text-xs text-[#f2f0ec]/60 font-mono-num">Starting engine...</div>
    `;
    this.uiHost.appendChild(this.loadingEl);
  }

  private buildGarageStage(): void {
    const g = this.sceneManager.garageGroup;
    g.position.copy(this.garageStageOrigin);

    const floorTex = Materials.createGarageFloorTexture();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62, metalness: 0.14 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    // Subtle circular turntable plinth border
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.85, 3.96, 64),
      new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0xd97706, emissiveIntensity: 0.45, roughness: 0.4 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.015;
    g.add(ring);

    // Studio dome backdrop
    const backdrop = new THREE.Mesh(
      new THREE.SphereGeometry(24, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0x181b1f, roughness: 0.95, side: THREE.BackSide }),
    );
    g.add(backdrop);

    // Overhead warm studio light panel
    const studioLight = new THREE.PointLight(0xfff1d6, 42, 26, 1.5);
    studioLight.position.set(4, 7, 5);
    g.add(studioLight);
    const fillLight = new THREE.PointLight(0xa3c2e0, 26, 26, 1.5);
    fillLight.position.set(-6, 5, -5);
    g.add(fillLight);
  }

  private showGaragePreview(vehicleId: VehicleId): void {
    if (this.garagePreviewMesh) {
      this.sceneManager.disposeObject(this.garagePreviewMesh);
      this.sceneManager.garageGroup.remove(this.garagePreviewMesh);
      this.garagePreviewMesh = null;
    }
    const cfg = VEHICLE_CONFIGS[vehicleId];
    const cust = {
      ...this.state.customizations[vehicleId],
      tireType: this.state.builds[vehicleId].tireType,
    };
    const rig = VehicleFactory.build(cfg, false, cust);
    const snap = this.damageSnapshots[vehicleId];
    if (snap && snap.overallCondition < 0.999) {
      const tmpDmg = new VehicleDamage(cfg, cust?.bumperStyle ?? 'standard');
      tmpDmg.loadSnapshot(snap);
      applyVisualDamageToRig(rig, tmpDmg, 0);
    }
    // Ground tires cleanly on the turntable surface
    const restY = cfg.wheels[0].radius + cfg.wheels[0].restLength * 0.65 - cfg.wheels[0].localY;
    rig.root.position.set(0, restY, 0);
    this.sceneManager.garageGroup.add(rig.root);
    this.garagePreviewMesh = rig.root;
  }

  private buildUI(): void {
    this.mainMenu = new MainMenu({
      onPlay: () => {
        this.audio.unlock();
        this.startFreeRoam();
      },
      onOpenGarage: () => {
        this.audio.unlock();
        this.setScreen('garage');
      },
      onOpenEnvironments: () => {
        this.audio.unlock();
        this.setScreen('environments');
      },
      onOpenMissions: () => {
        this.audio.unlock();
        this.setScreen('missions');
      },
      onOpenSettings: () => {
        this.audio.unlock();
        this.returnScreenFromSettings = 'title';
        this.setScreen('settings');
      },
    });
    this.mainMenu.setEnvironment(this.state.environmentId);

    this.garageUI = new Garage({
      onSelectPreview: (id) => {
        this.state.garagePreviewVehicleId = id;
        this.showGaragePreview(id);
      },
      onCustomizationChange: (id, cust) => {
        this.state.customizations[id] = {
          ...cust,
          tireType: this.state.builds[id].tireType,
        };
        this.showGaragePreview(id);
        if (id === this.state.vehicleId) {
          this.vehicleCustDirty = true;
        }
        this.progression.persist();
      },
      onSelectOrBuyTire: (id, tireType) => {
        const build = this.state.builds[id];
        const res = purchaseOrSelectTire(id, build, tireType, this.state.credits);
        if (!res.ok) {
          if (res.reason === 'insufficient_credits') {
            this.hud.showToast(`Need ${res.cost} CR for ${TIRE_PROFILES[tireType].name}`);
          }
          return;
        }
        this.state.credits = res.newCredits;
        this.state.customizations[id] = {
          ...this.state.customizations[id],
          tireType: build.tireType,
        };
        if (id === this.state.vehicleId && this.vehicle) {
          // Live update without rebuilding geometry or clearing existing tire damage
          this.vehicle.applyBuild(build);
          this.saveActiveDamageSnapshot();
        }
        this.progression.persist();
        this.showGaragePreview(id);
        this.garageUI.updateBuild(this.state.builds, this.state.credits, this.damageSnapshots, this.recoverySnapshots);
        const label = TIRE_PROFILES[tireType].name;
        this.hud.showToast(res.cost > 0 ? `Purchased ${label} (-${res.cost} CR)` : `Installed ${label}`);
      },
      onSetAxlePsi: (id, axleIndex, psi) => {
        const build = this.state.builds[id];
        const applied = setAxlePressure(id, build, axleIndex, psi);
        if (id === this.state.vehicleId && this.vehicle) {
          this.vehicle.applyBuild(build);
        }
        this.progression.persist();
        this.garageUI.updateBuild(this.state.builds, this.state.credits);
        this.hud.showToast(`Axle ${axleIndex + 1} set to ${applied} PSI`);
      },
      onApplyPressurePreset: (id, presetId) => {
        const build = this.state.builds[id];
        applyPressurePreset(id, build, presetId);
        if (id === this.state.vehicleId && this.vehicle) {
          this.vehicle.applyBuild(build);
        }
        this.progression.persist();
        this.garageUI.updateBuild(this.state.builds, this.state.credits);
        this.hud.showToast(`${PRESSURE_PRESET_LABELS[presetId]} pressure preset (${build.axlePsi.join('/')} PSI)`);
      },
      onBuyUpgrade: (id, category) => {
        const build = this.state.builds[id];
        const res = purchaseUpgrade(id, build, category, this.state.credits);
        if (!res.ok) {
          if (res.reason === 'insufficient_credits') {
            this.hud.showToast(`Need ${res.cost} CR for upgrade`);
          }
          return;
        }
        this.state.credits = res.newCredits;
        if (id === this.state.vehicleId && this.vehicle) {
          this.vehicle.applyBuild(build);
          this.saveActiveDamageSnapshot();
        }
        this.progression.persist();
        this.garageUI.updateBuild(this.state.builds, this.state.credits, this.damageSnapshots, this.recoverySnapshots);
        const meta = UPGRADE_CATALOG[id][category];
        this.hud.showToast(`${meta.name} Lv ${build.upgrades[category]} (-${res.cost} CR)`);
      },
      onRepairVehicle: (id) => {
        this.repairVehicle(id);
      },
      onConfirmAndDrive: (id) => {
        this.state.vehicleId = id;
        this.vehicleCustDirty = false;
        this.spawnVehicle(id);
        this.progression.persist();
        this.startFreeRoam();
      },
      onBack: () => {
        this.setScreen(this.state.previousScreen === 'paused' ? 'paused' : 'title');
      },
    });

    this.hud = new HUD({
      onPause: () => this.togglePause(),
      onCycleCamera: () => this.cycleCamera(),
      onToggleMute: () => this.toggleMute(),
      onToggleDiffLock: () => this.toggleDiffLock(),
      onToggleHeadlights: () => this.toggleHeadlights(),
      onCycleWeather: () => this.cycleWeather(),
      onRecover: () => this.recoverVehicle(),
    });

    this.missionUI = new MissionUI({
      onSelectEnvironment: (envId) => {
        if (envId !== this.state.environmentId) {
          this.loadEnvironment(envId);
          this.spawnVehicle(this.state.vehicleId);
          this.progression.persist();
        }
        this.startFreeRoam();
      },
      onStartMission: (m) => this.startMission(m),
      onBack: () => this.setScreen(this.state.previousScreen === 'paused' ? 'paused' : 'title'),
      onContinueFreeRoam: () => this.startFreeRoam(),
      onRetryMission: () => {
        if (this.missions.activeMission) {
          this.startMission(this.missions.activeMission);
        } else {
          this.startFreeRoam();
        }
      },
    });

    this.settingsUI = new Settings({
      onChange: (next) => this.applySettings(next),
      onResetSave: () => {
        this.progression.resetAll();
        this.applySettings(this.state.settings);
        this.loadEnvironment(this.state.environmentId);
        this.spawnVehicle(this.state.vehicleId);
        this.hud.showToast('Save data reset');
        this.settingsUI.openSettings(this.state.settings);
      },
      onBack: () => {
        if (this.settingsModalMode === 'pause') {
          this.returnScreenFromSettings = 'paused';
          this.setScreen('settings');
        } else {
          this.setScreen(this.returnScreenFromSettings);
        }
      },
      onResume: () => this.setScreen('playing'),
      onMainMenu: () => {
        this.missions.stop();
        this.checkpoints.clear();
        this.state.mission.active = false;
        this.setScreen('title');
      },
      onOpenGarage: () => this.setScreen('garage'),
      onOpenMissions: () => this.setScreen('missions'),
    });

    this.uiHost.append(
      this.mainMenu.el,
      this.garageUI.el,
      this.hud.el,
      this.missionUI.el,
      this.settingsUI.el,
    );
  }

  private wireEvents(): void {
    this.input.onCameraToggle = () => {
      if (this.state.screen === 'playing') this.cycleCamera();
    };
    this.input.onPauseToggle = () => {
      if (this.state.screen === 'playing' || this.state.screen === 'paused') {
        this.togglePause();
      } else if (this.state.screen === 'garage' || this.state.screen === 'environments' || this.state.screen === 'missions' || this.state.screen === 'settings') {
        this.setScreen('title');
      }
    };
    this.input.onStartOrConfirm = () => {
      if (this.state.screen === 'title') {
        this.audio.unlock();
        this.startFreeRoam();
      }
    };
    this.input.onMuteToggle = () => this.toggleMute();
    this.input.onHeadlightToggle = () => {
      if (this.state.screen === 'playing') this.toggleHeadlights();
    };
    this.input.onWeatherCycle = () => {
      if (this.state.screen === 'playing') this.cycleWeather();
    };
    this.input.onPerfToggle = () => {
      this.state.settings.showPerfOverlay = !this.state.settings.showPerfOverlay;
      this.progression.persist();
      this.hud.showToast(this.state.settings.showPerfOverlay ? 'Diagnostics ON' : 'Diagnostics OFF');
    };
    this.input.onWinchToggle = () => {
      if (this.state.screen === 'playing' && this.cameraManager.getMode() !== 'free') {
        this.setWinchMode(!this.winchMode);
      }
    };
    this.input.onBoardToggle = () => {
      if (this.state.screen === 'playing' && this.cameraManager.getMode() !== 'free') {
        this.toggleRecoveryBoard();
      }
    };
    this.input.onWinchEndToggle = () => {
      if (!this.vehicle || !this.winchMode) return;
      if (this.vehicle.winch.attached) {
        this.hud.showToast('Detach cable before switching front/rear');
        return;
      }
      this.vehicle.winch.activeEnd = this.vehicle.winch.activeEnd === 'front' ? 'rear' : 'front';
      this.winchCandidateIdx = 0;
      this.winchTargetAnchor = null;
      this.hud.showToast(`Winch end: ${this.vehicle.winch.activeEnd.toUpperCase()}`);
    };
    this.input.onWinchCycleAnchor = () => {
      if (!this.vehicle || !this.winchMode || this.vehicle.winch.attached) return;
      this.cycleWinchAnchor();
    };

    this.events.on('impact', ({ intensity, point, material, deltaSpeed, impulseNs, localDir, localPos }) => {
      this.cameraManager.addShake(intensity);
      let isDamaging = false;
      let isMetal = material === 'rock' || material === 'metal';

      if (this.vehicle && deltaSpeed !== undefined && localDir && localPos) {
        const dmgRes = this.vehicle.damage.applyImpact({
          deltaSpeed,
          impulseNs: impulseNs ?? this.vehicle.config.massKg * deltaSpeed,
          localDirX: localDir.x,
          localDirY: localDir.y,
          localDirZ: localDir.z,
          localPosX: localPos.x,
          localPosY: localPos.y,
          localPosZ: localPos.z,
          material,
          worldPointX: point.x,
          worldPointY: point.y,
          worldPointZ: point.z,
        });
        isDamaging = dmgRes.applied;
        isMetal = dmgRes.isMetalImpact;
        if (dmgRes.applied) {
          this.damageSnapshots[this.state.vehicleId] = this.vehicle.damage.toSnapshot();
          this.events.emit('vehicleDamaged', {
            hitZone: dmgRes.hitZone,
            severity: dmgRes.severity,
            newlyDamagedParts: dmgRes.newlyDamagedParts,
            isMetal: dmgRes.isMetalImpact,
            point,
          });
          const critical = dmgRes.newlyDamagedParts.find(
            (p) => p.endsWith('_blowout') || p.endsWith('_puncture') || p === 'engine' || p === 'steering' || p === 'drivetrain',
          );
          if (critical) {
            const label = critical.endsWith('_blowout')
              ? `Tire blowout (${critical.replace('_blowout', '')})`
              : critical.endsWith('_puncture')
                ? `Tire punctured (${critical.replace('_puncture', '')})`
                : `${critical.charAt(0).toUpperCase()}${critical.slice(1)} damaged`;
            this.hud.showToast(label);
          }
        }
      }

      this.audio.playImpact(intensity, this.state.settings.audio.effectsVolume, material, isDamaging);
      const col = material === 'wood' ? 0x6b4f35 : 0x9c8b76;
      this.weather.emitBurst(point.x, point.y, point.z, col, Math.floor(4 + intensity * 8), 3.2);
      if (isDamaging && isMetal) {
        this.weather.emitSparks(point.x, point.y, point.z, Math.floor(6 + intensity * 12), 5.6);
      }
    });

    this.events.on('gearShift', () => {
      this.audio.playGearShift();
    });
  }

  private applySettings(next: GameSettings): void {
    this.state.settings = next;
    this.quality.setPreset(next.quality, next.autoQuality);
    this.quality.current.particleDensity = next.particleDensity;
    this.quality.current.shadowsEnabled = next.shadowsEnabled;
    this.renderer.setPixelRatioCap(this.quality.current.pixelRatioCap);
    this.lighting.setShadowMapSize(this.quality.current.shadowMapSize, next.shadowsEnabled && this.quality.current.shadowsEnabled);
    this.world?.setDeformationQuality(next.deformationQuality);
    this.progression.persist();
  }

  private setScreen(screen: GameScreen): void {
    if (screen !== this.state.screen) {
      this.state.previousScreen = this.state.screen;
    }
    this.state.screen = screen;
    this.state.isPaused = screen === 'paused' || screen === 'settings' || screen === 'mission_complete';

    this.mainMenu.hide();
    this.garageUI.hide();
    this.hud.hide();
    this.missionUI.hide();
    this.settingsUI.hide();

    const inGarage = screen === 'garage';
    this.sceneManager.garageGroup.visible = inGarage;
    this.sceneManager.worldGroup.visible = !inGarage;
    this.sceneManager.vehicleGroup.visible = !inGarage;
    this.sceneManager.fxGroup.visible = !inGarage;
    this.sceneManager.missionGroup.visible = !inGarage;

    if (inGarage) {
      this.setWinchMode(false);
      this.saveActiveDamageSnapshot();
      this.lighting.setGarageMode(true, this.renderer.instance);
      this.state.garagePreviewVehicleId = this.state.vehicleId;
      this.showGaragePreview(this.state.vehicleId);
      this.garageUI.open(
        this.state.vehicleId,
        this.state.vehicleId,
        this.state.customizations,
        this.state.builds,
        this.damageSnapshots,
        this.state.credits,
        this.recoverySnapshots,
      );
    } else {
      if (this.vehicleCustDirty) {
        this.vehicleCustDirty = false;
        this.spawnVehicle(this.state.vehicleId);
      }
      this.lighting.setGarageMode(false, this.renderer.instance);
      const atmo = this.atmosphere.update(0, this.state.settings.weather, this.state.settings.timeOfDay, this.state.environmentId);
      this.lighting.applyAtmosphere(atmo, this.elapsedSec, this.renderer.instance);
    }

    if (screen === 'title') {
      this.mainMenu.setEnvironment(this.state.environmentId);
      this.mainMenu.show();
    } else if (screen === 'playing') {
      if (this.state.previousScreen === 'title') {
        this.world.deformation.clearQueue();
      }
      this.hud.show();
      this.cameraManager.reset();
    } else if (screen === 'environments') {
      this.missionUI.openEnvironments(this.state.environmentId);
    } else if (screen === 'missions') {
      this.missionUI.openMissions(this.state.completedMissions, this.state.credits);
    } else if (screen === 'settings') {
      this.settingsModalMode = 'settings';
      this.settingsUI.openSettings(this.state.settings);
    } else if (screen === 'paused') {
      this.setWinchMode(false);
      this.settingsModalMode = 'pause';
      this.hud.show();
      this.settingsUI.openPause();
    } else if (screen === 'mission_complete') {
      this.setWinchMode(false);
      this.hud.show();
    }
  }

  private loadEnvironment(envId: EnvironmentId): void {
    this.state.environmentId = envId;
    const maxAniso = this.renderer.instance.capabilities.getMaxAnisotropy();
    const vegDensity = this.state.settings.vegetationDensity || this.quality.current.vegetationScale;
    this.world.loadEnvironment(envId, vegDensity, maxAniso);
    const atmo = this.atmosphere.update(0, this.state.settings.weather, this.state.settings.timeOfDay, envId);
    this.lighting.applyAtmosphere(atmo, this.elapsedSec, this.renderer.instance);
    this.surfaces.setWetness(this.atmosphere.wetness);
    this.world.setWetness(this.atmosphere.wetness);
    this.weather.resetMarks();
    this.checkpoints.clear();
    this.mainMenu?.setEnvironment(envId);
  }

  private saveActiveDamageSnapshot(): void {
    if (!this.vehicle) return;
    if (this.vehicle.damage.hasAnyDamage()) {
      this.damageSnapshots[this.state.vehicleId] = this.vehicle.damage.toSnapshot();
    } else {
      delete this.damageSnapshots[this.state.vehicleId];
    }
    this.recoverySnapshots[this.state.vehicleId] = {
      maxPullKN: this.vehicle.winch.config.maxPullForceN / 1000,
      cableMaxLenM: this.vehicle.winch.config.cableMaxLength,
      cableCondition: this.vehicle.winch.cableCondition,
      cableBroken: this.vehicle.winch.cableBroken,
      motorCondition: this.vehicle.winch.motorCondition,
      boardsAvailable: this.vehicle.recoveryBoards.getAvailableCount(),
      boardsMax: this.vehicle.recoveryBoards.maxBoards,
    };
  }

  private repairVehicle(id: VehicleId): void {
    const cfg = VEHICLE_CONFIGS[id];
    const cust = this.state.customizations[id];
    const existingSnap = this.damageSnapshots[id];
    const recSnap = this.recoverySnapshots[id];
    let cost = 0;

    if (id === this.state.vehicleId && this.vehicle) {
      cost = this.vehicle.damage.getRepairCost();
    } else if (existingSnap) {
      const tmp = new VehicleDamage(cfg, cust?.bumperStyle ?? 'standard');
      tmp.loadSnapshot(existingSnap);
      cost = tmp.getRepairCost();
    }

    const winchNeedsRepair = !!(
      recSnap && (recSnap.cableBroken || recSnap.cableCondition < 0.99 || recSnap.motorCondition < 0.99)
    );
    if (winchNeedsRepair && recSnap) {
      const winchWear = recSnap.cableBroken
        ? 0.35
        : (1 - recSnap.cableCondition) * 0.25 + (1 - recSnap.motorCondition) * 0.2;
      cost += Math.max(25, Math.round((winchWear * 180) / 5) * 5);
    }

    if (cost <= 0 && !winchNeedsRepair && (!existingSnap || existingSnap.overallCondition >= 0.999)) {
      return;
    }

    const paid = this.state.credits >= cost;
    if (paid && cost > 0) {
      this.state.credits -= cost;
      this.progression.persist();
    }

    delete this.damageSnapshots[id];
    if (id === this.state.vehicleId && this.vehicle) {
      this.vehicle.repair();
      this.saveActiveDamageSnapshot();
    } else if (recSnap) {
      recSnap.cableBroken = false;
      recSnap.cableCondition = 1;
      recSnap.motorCondition = 1;
      recSnap.boardsAvailable = recSnap.boardsMax;
    }

    this.showGaragePreview(id);
    this.garageUI.updateCondition(this.damageSnapshots, this.state.credits, this.recoverySnapshots);
    this.events.emit('vehicleRepaired', { vehicleId: id });
    this.hud.showToast(paid && cost > 0 ? `${cfg.name} repaired (-${cost} CR)` : `${cfg.name} field-repaired`);
  }

  private getDamageWarnings(vehicle: Vehicle): string[] {
    const warnings: string[] = [];
    const dmg = vehicle.damage;
    if (dmg.mechanical.engine < 0.72) warnings.push('ENG');
    if (dmg.mechanical.transmission < 0.72 || dmg.mechanical.drivetrain < 0.72) warnings.push('TRN');
    if (dmg.mechanical.steering < 0.72 || Math.abs(dmg.mechanical.steeringBiasRad) > 0.03) warnings.push('STR');
    let suspWarn = false;
    for (const w of dmg.wheels) {
      if (w.blownOut) warnings.push(`${w.id} BLOWN`);
      else if (w.punctured) warnings.push(`${w.id} FLAT`);
      if (w.suspensionHealth < 0.65) suspWarn = true;
    }
    if (suspWarn) warnings.push('SUS');
    if (
      dmg.body.headlightLeft < 0.5 ||
      dmg.body.headlightRight < 0.5 ||
      dmg.body.taillightLeft < 0.5 ||
      dmg.body.taillightRight < 0.5
    ) {
      warnings.push('LGT');
    }
    if (dmg.mechanical.electrical < 0.72) warnings.push('ELEC');
    if (vehicle.waterState.engineStalled) warnings.push('STALL');
    else if (vehicle.waterState.engineExposure > 0.35 || vehicle.waterState.intakeDepth > 0) warnings.push('FLOOD');
    else if (vehicle.waterState.submergedFraction > 0.16) warnings.push('WADE');
    return warnings;
  }

  private spawnVehicle(vehicleId: VehicleId): void {
    if (this.vehicle) {
      this.saveActiveDamageSnapshot();
      this.sceneManager.vehicleGroup.remove(this.vehicle.group);
      this.sceneManager.disposeObject(this.vehicle.group);
      this.vehicle.dispose();
      this.vehicle = null;
    }

    const cfg = VEHICLE_CONFIGS[vehicleId];
    const spawn = this.world.getSpawnPoint();
    const activeBuild = this.state.builds[vehicleId];
    this.state.customizations[vehicleId] = {
      ...this.state.customizations[vehicleId],
      tireType: activeBuild.tireType,
    };
    this.vehicle = new Vehicle(
      cfg,
      this.physics,
      this.surfaces,
      spawn.x,
      spawn.y,
      spawn.z,
      spawn.yaw,
      this.state.customizations[vehicleId],
      this.world.deformation,
      this.world.waterVolume,
      this.world.anchorRegistry,
      activeBuild,
    );
    this.setWinchMode(false);
    this.prevEngineStalled = false;
    const snap = this.damageSnapshots[vehicleId];
    if (snap && snap.overallCondition < 0.999) {
      this.vehicle.damage.loadSnapshot(snap);
      applyVisualDamageToRig(this.vehicle.visual, this.vehicle.damage, this.elapsedSec);
    }
    this.vehicle.onGearShift = (from, to) => this.events.emit('gearShift', { from, to });
    this.vehicle.onRolloverChanged = (rolled) => {
      if (rolled && this.missions.activeMission?.noRolloverRequired && this.state.screen === 'playing') {
        this.hud.showToast('Rolled over — Mission requires clean balance. Restarting...');
        this.startMission(this.missions.activeMission);
      }
    };
    this.vehicle.onWinchEvent = (evt) => {
      if (!this.vehicle) return;
      const ax = this.vehicle.winch.attachWorldX;
      const ay = this.vehicle.winch.attachWorldY;
      const az = this.vehicle.winch.attachWorldZ;
      if (evt.cableBroke) {
        this.weather.emitSparks(ax, ay, az, 16, 6.2);
        this.audio.playImpact(0.95, this.state.settings.audio.effectsVolume, 'metal', true);
        this.hud.showToast('Winch cable snapped! Repair in Garage');
      } else if (evt.anchorFailed) {
        this.weather.emitBurst(ax, ay, az, 0x6b4f35, 10, 4.0);
        this.audio.playImpact(0.75, this.state.settings.audio.effectsVolume, 'wood', true);
        this.hud.showToast('Anchor gave way!');
      } else if (evt.overheatedNow) {
        this.hud.showToast('Winch motor overheated — cooling down');
      }
      this.saveActiveDamageSnapshot();
    };
    this.sceneManager.vehicleGroup.add(this.vehicle.group);
    this.controller.reset();
    this.collisions.reset();
    this.audio.configureVehicle(cfg);
    this.state.vehicleId = vehicleId;
  }

  private startFreeRoam(): void {
    this.missions.stop();
    this.checkpoints.clear();
    this.state.mode = 'freeroam';
    this.state.mission.active = false;
    this.setScreen('playing');
  }

  private startMission(mission: MissionDefinition): void {
    if (mission.environmentId !== this.state.environmentId) {
      this.loadEnvironment(mission.environmentId);
      this.spawnVehicle(this.state.vehicleId);
    }
    this.missions.start(mission.id);
    this.checkpoints.setCheckpoints(mission.checkpoints, (x, z) => this.world.getHeightAt(x, z));

    const startY = this.world.getHeightAt(mission.start.x, mission.start.z);
    this.setWinchMode(false);
    this.vehicle?.winch.detach();
    this.vehicle?.recoveryBoards.retrieveAll();
    this.vehicle?.teleport(mission.start.x, startY + 1.55, mission.start.z, mission.start.yaw);
    this.weather.resetMarks();

    this.state.mode = 'mission';
    this.state.mission = {
      active: true,
      id: mission.id,
      title: mission.title,
      objective: mission.objective,
      checkpointIndex: 0,
      totalCheckpoints: mission.checkpoints.length,
      distanceMeters: 0,
      bearingRad: 0,
      elapsedSec: 0,
      noRolloverRequired: mission.noRolloverRequired,
    };

    this.setScreen('playing');
    this.hud.showToast(`Mission started: ${mission.title}`);
  }

  private togglePause(): void {
    if (this.state.screen === 'playing') {
      this.setScreen('paused');
    } else if (this.state.screen === 'paused') {
      this.setScreen('playing');
    }
  }

  private cycleCamera(): void {
    const mode = this.cameraManager.cycleMode();
    if (mode === 'free') {
      this.setWinchMode(false);
    }
    this.input.clearJustPressed();
    this.state.cameraMode = mode;
    this.hud.showToast(`Camera: ${mode.charAt(0).toUpperCase() + mode.slice(1)}`);
  }

  private toggleMute(): void {
    this.state.settings.audio.muted = !this.state.settings.audio.muted;
    this.progression.persist();
    this.hud.showToast(this.state.settings.audio.muted ? 'Audio muted' : 'Audio enabled');
  }

  private toggleDiffLock(): void {
    if (!this.vehicle) return;
    const locked = this.vehicle.toggleDiffLock();
    this.hud.showToast(locked ? 'Differentials Locked' : 'Differentials Open');
  }

  private toggleHeadlights(): void {
    if (!this.vehicle) return;
    const current = this.manualHeadlights !== null ? this.manualHeadlights : this.state.isNight;
    this.manualHeadlights = !current;
    this.vehicle.headlightsOn = this.manualHeadlights;
    this.hud.showToast(this.manualHeadlights ? 'Headlights ON' : 'Headlights OFF');
  }

  private cycleWeather(): void {
    const idx = WEATHER_ORDER.indexOf(this.state.settings.weather);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.state.settings.weather = next;
    this.progression.persist();
    this.hud.showToast(`Weather: ${WEATHER_LABELS[next]}`);
  }

  private recoverVehicle(): void {
    if (!this.vehicle) return;
    this.recovery.recoverVehicle(this.vehicle, (x, z) => this.world.getHeightAt(x, z));
    this.hud.showToast('Vehicle recovered');
  }

  private setWinchMode(active: boolean): void {
    this.winchMode = active;
    this.input.winchModeActive = active;
    if (!active) {
      this.winchTargetAnchor = null;
      this.winchTargetValid = false;
      this.winchTargetDist = 0;
      if (this.vehicle) {
        this.vehicle.winch.stop();
      }
    } else if (this.vehicle) {
      this.winchCandidateIdx = 0;
      this.updateWinchTargeting();
      this.hud.showToast('Winch mode ON (E hook · W/S reel · Q release)');
    }
  }

  private cycleWinchAnchor(): void {
    if (!this.vehicle) return;
    this.vehicle.getPosition(_vPos);
    this.vehicle.getQuaternion(_vQuat);
    this.vehicle.winch.computeWorldAttachPoint(_vPos.x, _vPos.y, _vPos.z, _vQuat.x, _vQuat.y, _vQuat.z, _vQuat.w);
    this.world.anchorRegistry.queryNearby(
      this.vehicle.winch.attachWorldX,
      this.vehicle.winch.attachWorldZ,
      this.vehicle.winch.config.cableMaxLength + 6,
      this.winchAnchorScratch,
    );
    if (this.winchAnchorScratch.length === 0) {
      this.winchTargetAnchor = null;
      this.hud.showToast('No recovery anchors nearby');
      return;
    }
    this.winchCandidateIdx = (this.winchCandidateIdx + 1) % this.winchAnchorScratch.length;
    this.winchTargetAnchor = this.winchAnchorScratch[this.winchCandidateIdx];
  }

  private updateWinchTargeting(): void {
    if (!this.vehicle || !this.winchMode) {
      this.winchTargetAnchor = null;
      this.winchTargetValid = false;
      this.winchTargetDist = 0;
      return;
    }
    const winch = this.vehicle.winch;
    this.vehicle.getPosition(_vPos);
    this.vehicle.getQuaternion(_vQuat);
    this.vehicle.getForwardVector(_vFwd);
    winch.computeWorldAttachPoint(_vPos.x, _vPos.y, _vPos.z, _vQuat.x, _vQuat.y, _vQuat.z, _vQuat.w);

    if (winch.attached && winch.anchor) {
      this.winchTargetAnchor = winch.anchor;
      this.winchTargetValid = true;
      this.winchTargetDist = winch.actualDistance;
      return;
    }

    this.world.anchorRegistry.queryNearby(
      winch.attachWorldX,
      winch.attachWorldZ,
      winch.config.cableMaxLength + 8,
      this.winchNearbyScratch,
    );

    const aimDirX = winch.activeEnd === 'front' ? _vFwd.x : -_vFwd.x;
    const aimDirZ = winch.activeEnd === 'front' ? _vFwd.z : -_vFwd.z;
    if (
      !this.winchTargetAnchor ||
      this.winchTargetAnchor.broken ||
      !this.winchTargetAnchor.available ||
      Math.hypot(
        this.winchTargetAnchor.x - winch.attachWorldX,
        this.winchTargetAnchor.z - winch.attachWorldZ,
      ) > winch.config.cableMaxLength + 8
    ) {
      this.winchTargetAnchor = this.world.anchorRegistry.findBestTarget(
        winch.attachWorldX,
        winch.attachWorldY,
        winch.attachWorldZ,
        aimDirX,
        aimDirZ,
        winch.config.cableMaxLength,
        this.winchAnchorScratch,
        (x, z) => this.world.getHeightAt(x, z),
        0.05,
      );
    }

    if (this.winchTargetAnchor) {
      const a = this.winchTargetAnchor;
      const dist = Math.hypot(
        a.x - winch.attachWorldX,
        a.y - winch.attachWorldY,
        a.z - winch.attachWorldZ,
      );
      const blocked = RecoveryAnchorRegistry.isBlockedByTerrain(
        winch.attachWorldX,
        winch.attachWorldY,
        winch.attachWorldZ,
        a.x,
        a.y,
        a.z,
        (x, z) => this.world.getHeightAt(x, z),
      );
      this.winchTargetDist = dist;
      this.winchTargetValid = !winch.cableBroken && !a.broken && a.available && dist >= 1.2 && dist <= winch.config.cableMaxLength && !blocked;
    } else {
      this.winchTargetValid = false;
      this.winchTargetDist = 0;
    }
  }

  private toggleRecoveryBoard(): void {
    if (!this.vehicle) return;
    this.vehicle.getPosition(_vPos);
    this.vehicle.getForwardVector(_vFwd);
    const mgr = this.vehicle.recoveryBoards;

    if (mgr.getAvailableCount() === 0) {
      if (mgr.retrieveNearest(_vPos.x, _vPos.z, 14)) {
        this.hud.showToast(`Board retrieved (${mgr.getAvailableCount()}/${mgr.maxBoards})`);
      } else {
        this.hud.showToast('Drive closer to retrieve boards');
      }
      return;
    }

    // Place in front of the left/right front wheel track so tire rolls straight across
    const yaw = Math.atan2(-_vFwd.x, -_vFwd.z);
    const rightX = -_vFwd.z;
    const rightZ = _vFwd.x;
    const trackIdx = mgr.getDeployedCount() % 2;
    const lateral = (trackIdx === 0 ? -1 : 1) * this.vehicle.config.chassisHalfExtents.x * 0.85;
    const ahead = this.vehicle.config.chassisHalfExtents.z + 0.95;
    const tx = _vPos.x + _vFwd.x * ahead + rightX * lateral;
    const tz = _vPos.z + _vFwd.z * ahead + rightZ * lateral;
    const ty = this.world.getHeightAt(tx, tz);
    const res = mgr.deployAt(_vPos.x, _vPos.z, tx, ty, tz, yaw);
    if (res.ok) {
      this.hud.showToast(`Traction board deployed (${mgr.getAvailableCount()}/${mgr.maxBoards} left)`);
    } else if (res.reason === 'limit_reached') {
      this.hud.showToast('Both recovery boards deployed');
    } else {
      this.hud.showToast('Too far to deploy recovery board');
    }
  }

  private fixedUpdate(dt: number): void {
    if (!this.vehicle) return;

    const t0 = performance.now();
    if (this.state.screen === 'playing') {
      if (this.cameraManager.getMode() === 'free') {
        // Hold parked brake gently so flying the free camera doesn't drive the truck away
        this.vehicle.winch.stop();
        this.vehicle.applyControls(0, 0.35, 0, true);
      } else {
        if (this.winchMode) {
          if (this.input.isWinchAttachPressed()) {
            this.updateWinchTargeting();
            if (this.winchTargetAnchor) {
              this.vehicle.getPosition(_vPos);
              this.vehicle.getQuaternion(_vQuat);
              const att = this.vehicle.winch.attach(
                this.winchTargetAnchor,
                _vPos.x,
                _vPos.y,
                _vPos.z,
                _vQuat.x,
                _vQuat.y,
                _vQuat.z,
                _vQuat.w,
                (x, z) => this.world.getHeightAt(x, z),
              );
              if (att.ok) {
                this.audio.playGearShift();
                this.hud.showToast(`Winch attached (${att.distance.toFixed(1)}m)`);
              } else {
                const reasonLabel =
                  att.reason === 'broken'
                    ? 'Winch cable is broken'
                    : att.reason === 'out_of_range'
                      ? 'Anchor out of range'
                      : att.reason === 'blocked'
                        ? 'Cable line blocked by terrain'
                        : 'Cannot attach here';
                this.hud.showToast(reasonLabel);
              }
            } else {
              this.hud.showToast('No recovery anchor targeted');
            }
          }
          if (this.input.isWinchDetachPressed() && this.vehicle.winch.attached) {
            this.vehicle.winch.detach();
            this.hud.showToast('Winch detached');
          }
          this.vehicle.winch.reelCommand = this.input.getWinchReelCommand();
        } else {
          this.vehicle.winch.stop();
        }

        const rawInput = this.input.pollVehicleInput();
        const res = this.controller.update(this.vehicle, rawInput, dt, this.state.settings.transmission);
        if (res.recovered) {
          this.recovery.recoverVehicle(this.vehicle, (x, z) => this.world.getHeightAt(x, z));
          this.hud.showToast('Vehicle recovered');
        }
      }
      this.vehicle.stepPhysics(dt, this.state.settings.transmission);
      this.physics.step();

      // Impact detection for deterministic vehicle damage, audio, sparks & camera shake
      const lv = this.vehicle.body.linvel();
      const p = this.vehicle.body.translation();
      const q = this.vehicle.body.rotation();
      const grounded = this.vehicle.wheels.find((w) => w.grounded);
      const impactMat = this.vehicle.underbodyContact
        ? 'rock'
        : grounded
          ? grounded.surface.type
          : 'rock';
      this.collisions.sampleVehicleVelocity(
        lv.x,
        lv.y,
        lv.z,
        p,
        this.elapsedSec,
        impactMat,
        q,
        this.vehicle.config.massKg,
        this.vehicle.config.chassisHalfExtents,
      );
    } else if (this.state.screen === 'title') {
      // Gently hold parked vehicle on ground so suspension sits naturally in title scene
      this.vehicle.applyControls(0, 0.35, 0, true);
      this.vehicle.stepPhysics(dt, 'auto');
      this.physics.step();
    }
    this.physicsMsAcc = this.physicsMsAcc * 0.85 + (performance.now() - t0) * 0.15;
  }

  private renderFrame(alpha: number, frameDt: number): void {
    this.elapsedSec += frameDt;
    this.state.fps = this.loop.fps;

    // Optional automatic graphics scaling
    const downgraded = this.quality.monitorPerformance(this.loop.fps, frameDt, this.renderer.isSoftwareGl);
    if (downgraded) {
      this.state.settings.quality = downgraded;
      this.state.settings.deformationQuality = downgraded;
      this.world.setDeformationQuality(downgraded);
      this.renderer.setPixelRatioCap(this.quality.current.pixelRatioCap);
      this.lighting.setShadowMapSize(this.quality.current.shadowMapSize, this.quality.current.shadowsEnabled);
    }

    const drag = this.input.consumeMouseDrag();

    if (this.state.screen === 'garage') {
      if (drag.dragging || drag.wheel !== 0) {
        this.cameraManager.orbitGarage(drag.dx, drag.wheel);
      }
      this.cameraManager.updateGarage(frameDt, this.garageStageOrigin, drag.dragging);
      this.renderer.render(this.sceneManager.scene, this.cameraManager.camera);
      return;
    }

    // Dynamic 24h cycle while actively playing
    if (this.state.settings.dynamicTime && this.state.screen === 'playing') {
      this.state.settings.timeOfDay = (this.state.settings.timeOfDay + frameDt * 0.08) % 24;
    }

    const atmo = this.atmosphere.update(
      frameDt,
      this.state.settings.weather,
      this.state.settings.timeOfDay,
      this.state.environmentId,
    );
    this.surfaces.setWetness(this.atmosphere.wetness);
    this.world.setWetness(this.atmosphere.wetness);
    this.state.wetness = this.atmosphere.wetness;
    this.state.isNight = atmo.isNight;
    this.lighting.applyAtmosphere(atmo, this.elapsedSec, this.renderer.instance);

    this.world.update(this.elapsedSec);
    if (this.state.screen === 'playing') {
      this.world.updateDeformation(frameDt, this.cameraManager.camera.position);
    }

    if (this.vehicle) {
      this.vehicle.headlightsOn = this.manualHeadlights !== null ? this.manualHeadlights : atmo.isNight;
      const showDebug = this.state.settings.showTelemetry && this.state.screen === 'playing';
      const cockpitActive = this.state.cameraMode === 'cockpit' && this.state.screen === 'playing';
      this.vehicle.syncVisual(alpha, showDebug, cockpitActive, this.elapsedSec);
      this.vehicle.getPosition(_vPos);
      this.vehicle.getQuaternion(_vQuat);
      this.lighting.trackTarget(_vPos);

      const speedMs = this.vehicle.getSpeedMs();
      this.world.setVehicleWaterWake(
        _vPos.x,
        _vPos.z,
        speedMs,
        this.vehicle.waterState.submergedFraction,
        this.vehicle.waterState.turbidity,
      );
      if (this.vehicle.waterState.engineStalled && !this.prevEngineStalled && this.state.screen === 'playing') {
        this.prevEngineStalled = true;
        this.hud.showToast('Engine flooded — recover & repair in Garage');
      } else if (!this.vehicle.waterState.engineStalled) {
        this.prevEngineStalled = false;
      }

      // Winch targeting & lightweight catenary/board rendering (optional off on low quality)
      if (this.state.screen === 'playing') {
        if (this.winchMode) {
          this.updateWinchTargeting();
        }
        this.world.winchVisuals.setEnabled(this.state.settings.quality !== 'low');
        this.world.winchVisuals.update(
          this.vehicle.winch,
          this.vehicle.recoveryBoards.boards,
          this.winchMode,
          this.winchTargetAnchor,
          this.winchTargetValid,
          this.winchNearbyScratch,
          this.elapsedSec,
        );
      } else {
        this.world.winchVisuals.hideAll();
      }

      if (this.state.screen === 'title') {
        this.cameraManager.updateTitleShowcase(frameDt, _vPos, (x, z) => this.world.getHeightAt(x, z));
      } else if (this.state.screen === 'playing' || this.state.screen === 'paused' || this.state.screen === 'mission_complete') {
        const wheelBaseLen = this.vehicle.config.appearance.bodyLength;
        const freeMove = this.state.screen === 'playing' && this.cameraManager.getMode() === 'free'
          ? this.input.pollFreeCamMove()
          : undefined;
        this.cameraManager.updateDriving(
          frameDt,
          _vPos,
          _vQuat,
          speedMs,
          this.vehicle.config.cockpitOffset,
          wheelBaseLen,
          (x, z) => this.world.getHeightAt(x, z),
          this.state.screen === 'playing' ? drag : { dx: 0, dy: 0, dragging: false },
          this.state.settings.cameraShake,
          freeMove,
        );
      }

      // Weather, rain streaks, dust, mud, water splashes & tire marks
      if (this.state.screen === 'playing') {
        this.weather.update(
          frameDt,
          this.vehicle,
          this.state.settings.particleDensity,
          atmo.rainIntensity,
          this.cameraManager.camera.position,
          (x, z) => this.world.deformation.getRutDepthAt(x, z),
        );

        // Update mission checkpoints
        if (this.missions.activeMission) {
          this.missions.elapsedSec += frameDt;
          const cp = this.checkpoints.checkVehicle(_vPos, this.elapsedSec);
          if (cp.reached) {
            this.audio.playCheckpoint();
            if (cp.completed) {
              const m = this.missions.activeMission;
              const isNewBest = this.progression.recordMissionComplete(m.id, this.missions.elapsedSec, m.reward);
              this.state.mission.active = false;
              this.setScreen('mission_complete');
              this.missionUI.openMissionComplete(m.title, this.missions.elapsedSec, m.reward, isNewBest);
            } else {
              this.hud.showToast(`Checkpoint ${this.checkpoints.getActiveIndex()} / ${this.checkpoints.getTotal()}`);
            }
          }
          const activePt = this.checkpoints.getActivePoint();
          if (activePt) {
            this.vehicle.getForwardVector(_vFwd);
            const dx = activePt.x - _vPos.x;
            const dz = activePt.z - _vPos.z;
            const targetAngle = Math.atan2(dx, dz);
            const fwdAngle = Math.atan2(_vFwd.x, _vFwd.z);
            this.state.mission.checkpointIndex = this.checkpoints.getActiveIndex();
            this.state.mission.distanceMeters = cp.distance;
            this.state.mission.bearingRad = fwdAngle - targetAngle;
            this.state.mission.elapsedSec = this.missions.elapsedSec;
          }
        }

        // Audio layer update
        let maxSlip = 0;
        let anyWater = false;
        let primarySurf = 'dirt';
        for (const w of this.vehicle.wheels) {
          if (w.grounded) {
            primarySurf = w.surface.soundProfile;
            maxSlip = Math.max(maxSlip, Math.abs(w.forces.slipRatio) + Math.abs(w.forces.slipAngleRad));
          }
          if (w.inWater) anyWater = true;
        }
        const riverDist = this.world.generator.getRiverDist(_vPos.x, _vPos.z);
        const riverProx = Math.max(0, 1 - riverDist / 28);
        this.audio.update(
          frameDt,
          this.state.settings.audio,
          this.vehicle.drivetrain.transmission.rpm,
          this.vehicle.config.maxRpm,
          this.vehicle.throttle,
          speedMs,
          maxSlip,
          primarySurf,
          anyWater,
          riverProx,
          this.state.environmentId === 'wilderness',
          true,
          atmo.rainIntensity,
          atmo.isNight,
        );

        // Throttled HUD sync (~25Hz keeps DOM ultra-snappy with minimal overhead)
        if (this.elapsedSec - this.lastHudSync > 0.04) {
          this.lastHudSync = this.elapsedSec;
          const info = this.renderer.instance.info;
          const dom = this.renderer.domElement;
          this.state.perf = {
            fps: this.loop.fps,
            frameMs: frameDt * 1000,
            physicsMs: this.physicsMsAcc,
            renderMs: this.renderMsLast,
            drawCalls: info.render.calls,
            triangles: info.render.triangles,
            activeParticles: this.weather.activeParticleCount,
            deformChunks: this.world.deformationRenderer.activeRenderChunkCount,
            deformMs: this.world.deformation.lastFlushMs + this.world.deformationRenderer.lastUploadMs,
            deformCollChunks: this.world.terrainCollision.deformedCollisionChunks,
            deformCollMs: this.world.terrainCollision.lastRebuildMs,
            deformCollRebuilds: this.world.terrainCollision.totalRebuilds,
            damageImpacts: this.vehicle.damage.totalImpacts,
            damageCalcMs: this.vehicle.damage.lastCalcMs,
            resolution: `${dom.width}×${dom.height}`,
          };
          this.state.telemetry = {
            speedMs,
            speedKmh: speedMs * 3.6,
            rpm: this.vehicle.drivetrain.transmission.rpm,
            maxRpm: this.vehicle.config.maxRpm,
            gear: this.vehicle.drivetrain.transmission.gear,
            throttle: this.vehicle.throttle,
            brake: this.vehicle.brake,
            handbrake: this.vehicle.handbrake,
            steerAngleDeg: (this.vehicle.steerRad * 180) / Math.PI,
            drivetrainMode: this.vehicle.drivetrain.getModeLabel(),
            engineTempC: this.vehicle.drivetrain.transmission.engineTempC,
            diffLock: this.vehicle.drivetrain.diffLock,
            headlightsOn: this.vehicle.headlightsOn,
            isRolled: this.vehicle.isRolled,
            mudLevel: this.vehicle.mudLevel,
            underbodyContact: this.vehicle.underbodyContact,
            underbodyDragN: this.vehicle.underbodyDragN,
            waterDepth: this.vehicle.waterState.maxDepth,
            waterSubmerged: this.vehicle.waterState.submergedFraction,
            engineFlood: this.vehicle.waterState.engineExposure,
            engineStalled: this.vehicle.waterState.engineStalled,
            electricalHealth: this.vehicle.damage.mechanical.electrical,
            buoyancyForceN: this.vehicle.waterState.totalBuoyancyN,
            waterDragN: this.vehicle.waterState.totalDragN,
            waterFlowSpeed: this.vehicle.waterState.flowSpeed,
            damageOverall: this.vehicle.damage.getOverallCondition(),
            damageWarnings: this.getDamageWarnings(this.vehicle),
            winchMode: this.winchMode,
            winchAttached: this.vehicle.winch.attached,
            winchStatus: this.vehicle.winch.status,
            winchEnd: this.vehicle.winch.activeEnd,
            winchCableLen: this.vehicle.winch.cableLength,
            winchMaxLen: this.vehicle.winch.config.cableMaxLength,
            winchTensionN: this.vehicle.winch.tensionN,
            winchForceN: this.vehicle.winch.appliedForceN,
            winchMotorTemp: this.vehicle.winch.motorTemp,
            winchMotorCondition: this.vehicle.winch.motorCondition,
            winchCableCondition: this.vehicle.winch.cableCondition,
            winchCableBroken: this.vehicle.winch.cableBroken,
            winchAnchorLabel: this.vehicle.winch.anchor?.label ?? '',
            winchAnchorType: this.vehicle.winch.anchor?.type ?? '',
            winchTargetLabel: this.winchTargetAnchor?.label ?? '',
            winchTargetDist: this.winchTargetDist,
            winchTargetValid: this.winchTargetValid,
            boardsDeployed: this.vehicle.recoveryBoards.getDeployedCount(),
            boardsAvailable: this.vehicle.recoveryBoards.getAvailableCount(),
            wheels: this.vehicle.getWheelTelemetry(),
          };
          this.hud.update(this.state, 0.04);
        }
      }
    }

    const rt0 = performance.now();
    this.renderer.render(this.sceneManager.scene, this.cameraManager.camera);
    this.renderMsLast = this.renderMsLast * 0.8 + (performance.now() - rt0) * 0.2;
  }

  dispose(): void {
    this.disposed = true;
    this.loop?.stop();
    this.input.detach();
    this.audio.dispose();
    this.vehicle?.dispose();
    this.world?.dispose();
    this.weather.dispose();
    this.checkpoints.dispose();
    this.lighting?.dispose();
    this.physics.dispose();
    this.renderer?.dispose();
    this.events.clear();
    this.uiHost.innerHTML = '';
  }
}
