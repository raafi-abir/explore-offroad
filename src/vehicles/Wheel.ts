import { Suspension } from './Suspension';
import { TireModel, type TireForces } from './TireModel';
import type { WheelMountConfig } from './VehicleConfig';
import { SURFACES, type SurfaceProperties } from '../physics/SurfaceManager';

/**
 * Represents one physically simulated wheel assembly with independent raycast
 * suspension, angular velocity, slip tracking, surface detection, and visual node refs.
 */
export class Wheel {
  public readonly suspension: Suspension;
  public readonly tireModel = new TireModel();
  public readonly forces: TireForces = {
    fx: 0,
    fy: 0,
    slipRatio: 0,
    slipAngleRad: 0,
    rollingResistanceForce: 0,
    frictionLimit: 0,
    isSliding: false,
  };

  public omega = 0; // angular speed (rad/s)
  public spinAngle = 0; // cumulative visual rotation
  public steerAngle = 0; // radians (+ = left)
  public grounded = false;
  public inWater = false;
  public waterDepth = 0;
  public waterSubmergedFraction = 0; // 0 = dry, 0..1 = partial, 1 = fully submerged wheel
  public waterFlowX = 0;
  public waterFlowZ = 0;
  public waterTurbidity = 0;
  public waterDragForceN = 0;
  public surface: SurfaceProperties = SURFACES.dirt;
  public contactPoint = { x: 0, y: 0, z: 0 };
  public contactNormal = { x: 0, y: 1, z: 0 };
  public worldCenter = { x: 0, y: 0, z: 0 };
  public suspensionCompressionRatio = 0;
  public wheelInertia: number;
  public staticDeflection = 0; // elastic rubber contact-patch deflection (m) for static hold
  public rutDepth = 0;
  public compaction = 0;
  public tirePsi = 32; // independent per-wheel tire pressure (PSI)

  constructor(public readonly config: WheelMountConfig) {
    this.suspension = new Suspension(
      config.restLength,
      config.maxCompression,
      config.maxExtension,
      config.springStiffness,
      config.bumpDamping,
      config.reboundDamping,
    );
    // Approximate solid tire+rim moment of inertia (I = 0.65 * m * r^2)
    const wheelMassKg = config.radius > 0.5 ? 58 : 34;
    this.wheelInertia = 0.65 * wheelMassKg * config.radius * config.radius;
  }

  reset(): void {
    this.suspension.reset();
    this.omega = 0;
    this.spinAngle = 0;
    this.steerAngle = 0;
    this.grounded = false;
    this.inWater = false;
    this.waterDepth = 0;
    this.waterSubmergedFraction = 0;
    this.waterFlowX = 0;
    this.waterFlowZ = 0;
    this.waterTurbidity = 0;
    this.waterDragForceN = 0;
    this.suspensionCompressionRatio = 0;
    this.staticDeflection = 0;
    this.rutDepth = 0;
    this.compaction = 0;
    this.forces.fx = 0;
    this.forces.fy = 0;
    this.forces.slipRatio = 0;
    this.forces.slipAngleRad = 0;
    this.forces.isSliding = false;
  }
}
