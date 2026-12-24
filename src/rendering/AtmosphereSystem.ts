import * as THREE from 'three';
import type { EnvironmentId, WeatherType } from '../config/GameConfig';

export interface AtmosphereState {
  weather: WeatherType;
  timeOfDay: number; // 0..24
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  rainIntensity: number; // 0..1
  wetnessTarget: number; // 0..1
  cloudiness: number; // 0..1
  starVisibility: number; // 0..1
  isNight: boolean;
}

const _cA = new THREE.Color();
const _cB = new THREE.Color();

/**
 * Computes physically grounded outdoor sky, sunlight arc, fog density,
 * cloudiness, rain intensity, and wetness targets across weather presets
 * and a continuous 24-hour day/night cycle.
 */
export class AtmosphereSystem {
  public readonly state: AtmosphereState = {
    weather: 'clear',
    timeOfDay: 14.5,
    sunDir: new THREE.Vector3(0.5, 0.72, 0.4).normalize(),
    sunColor: new THREE.Color(0xffe8c2),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color(0x8fb4d4),
    hemiGround: new THREE.Color(0x524634),
    hemiIntensity: 0.92,
    skyTop: new THREE.Color(0x4b79a8),
    skyHorizon: new THREE.Color(0xc2d1d8),
    skyBottom: new THREE.Color(0x6f6e62),
    fogColor: new THREE.Color(0xbaccd4),
    fogDensity: 0.0042,
    exposure: 1.05,
    rainIntensity: 0,
    wetnessTarget: 0,
    cloudiness: 0.15,
    starVisibility: 0,
    isNight: false,
  };

  public wetness = 0;

  update(dt: number, weather: WeatherType, timeOfDay: number, envId: EnvironmentId): AtmosphereState {
    const s = this.state;
    s.weather = weather;
    s.timeOfDay = ((timeOfDay % 24) + 24) % 24;

    // Sun angle arc: sunrise ~6:00, solar noon 12:30, sunset ~19:00
    const hourAngle = ((s.timeOfDay - 6.0) / 13.0) * Math.PI;
    const elev = Math.sin(hourAngle); // +1 at noon, 0 at sunrise/sunset, negative at night
    const horiz = Math.cos(hourAngle);

    s.sunDir.set(horiz * 0.85, Math.max(-0.45, elev * 0.92), envId === 'wilderness' ? 0.48 : -0.45).normalize();
    s.isNight = elev < 0.06;

    // Smooth day / golden-hour / night weights
    const dayW = Math.max(0, Math.min(1, (elev - 0.08) / 0.45));
    const duskW = Math.max(0, 1 - Math.abs(elev - 0.06) / 0.28);
    const nightW = Math.max(0, Math.min(1, (-elev + 0.06) / 0.3));
    s.starVisibility = Math.max(0, Math.min(1, nightW * 1.2 - 0.2));

    // Weather modifiers
    let rainTarget = 0;
    let wetTarget = 0;
    let cloud = 0.15;
    let fogMult = 1.0;

    switch (weather) {
      case 'clear':
        cloud = 0.12;
        fogMult = 0.88;
        break;
      case 'cloudy':
        cloud = 0.68;
        fogMult = 1.35;
        wetTarget = 0.08;
        break;
      case 'light_rain':
        cloud = 0.82;
        rainTarget = 0.45;
        wetTarget = 0.68;
        fogMult = 1.85;
        break;
      case 'heavy_rain':
        cloud = 0.96;
        rainTarget = 1.0;
        wetTarget = 1.0;
        fogMult = 2.6;
        break;
      case 'fog':
        cloud = 0.55;
        fogMult = 4.2;
        wetTarget = 0.22;
        break;
      case 'mist':
        cloud = 0.62;
        fogMult = 3.1;
        wetTarget = 0.3;
        break;
    }

    s.rainIntensity = rainTarget;
    s.wetnessTarget = wetTarget;
    s.cloudiness = cloud;

    // Smooth physical wetness buildup & drying
    const wetRate = wetTarget > this.wetness ? 0.32 : 0.14;
    this.wetness += (wetTarget - this.wetness) * Math.min(1, dt * wetRate);

    // Sky palette blending (day -> golden hour -> twilight/night -> overcast storm tint)
    const baseTopDay = envId === 'wilderness' ? 0x4574a4 : 0x355a84;
    const baseHorizDay = envId === 'wilderness' ? 0xc2d3db : 0xb7c9d8;
    const overcastTop = 0x525b64;
    const overcastHoriz = 0x89949d;

    _cA.setHex(baseTopDay).lerp(_cB.setHex(0xd47e42), duskW * 0.48).lerp(_cB.setHex(0x0c1322), nightW);
    s.skyTop.copy(_cA).lerp(_cB.setHex(overcastTop), cloud * 0.68 * (1 - nightW * 0.7));

    _cA.setHex(baseHorizDay).lerp(_cB.setHex(0xe59c5b), duskW * 0.68).lerp(_cB.setHex(0x162033), nightW);
    s.skyHorizon.copy(_cA).lerp(_cB.setHex(overcastHoriz), cloud * 0.72 * (1 - nightW * 0.65));

    s.skyBottom.setHex(envId === 'wilderness' ? 0x5d5e50 : 0x565a60).lerp(_cB.setHex(0x0e1116), nightW * 0.85);
    s.fogColor.copy(s.skyHorizon);

    // Fog density
    const baseFog = envId === 'wilderness' ? 0.004 : 0.0036;
    s.fogDensity = baseFog * fogMult * (1 + nightW * 0.35);

    // Sunlight & moonlight
    const sunHex = _cA.setHex(0xfff0d4).lerp(_cB.setHex(0xffa459), duskW * 0.72);
    if (nightW > 0.65) {
      // Soft cool moonlight so silhouettes stay legible even without headlights
      s.sunColor.setHex(0x7ca2cf);
      s.sunIntensity = 0.52 * (1 - cloud * 0.35);
      s.sunDir.set(-0.4, 0.78, 0.35).normalize();
    } else {
      s.sunColor.copy(sunHex);
      const rawSun = 0.45 + dayW * 2.15 + duskW * 0.85;
      s.sunIntensity = rawSun * (1 - cloud * 0.55);
    }

    s.hemiSky.setHex(0x8cb3d6).lerp(_cB.setHex(0x6e7884), cloud * 0.65).lerp(_cB.setHex(0x283854), nightW * 0.85);
    s.hemiGround.setHex(envId === 'wilderness' ? 0x4b4232 : 0x484641).lerp(_cB.setHex(0x111418), nightW * 0.75);
    s.hemiIntensity = (0.38 + dayW * 0.62 + duskW * 0.25) * (1 - cloud * 0.18);

    s.exposure = 0.94 + dayW * 0.14 + duskW * 0.06 - rainTarget * 0.08 + nightW * 0.12;
    return s;
  }
}
