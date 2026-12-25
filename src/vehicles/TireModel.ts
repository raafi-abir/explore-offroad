import type { SurfaceProperties } from '../physics/SurfaceManager';
import type { TirePressureModifiers, TireProfile } from './TireConfig';

export interface TireForces {
  fx: number; // longitudinal force (N) along wheel forward
  fy: number; // lateral force (N) along wheel right
  slipRatio: number;
  slipAngleRad: number;
  rollingResistanceForce: number;
  frictionLimit: number;
  isSliding: boolean;
}

/**
 * Simplified Pacejka-inspired brush tire model with combined longitudinal & lateral
 * friction circle limits, surface-dependent grip, wheel spin/lock, and rolling resistance.
 */
export class TireModel {
  static pacejka(slip: number, stiffness: number, peak: number, shape = 1.38): number {
    // Classic Magic Formula approximation: D * sin(C * atan(B * s))
    return peak * Math.sin(shape * Math.atan(stiffness * slip));
  }

  computeForces(
    normalForce: number,
    vLong: number, // m/s forward (+ = forward)
    vLat: number, // m/s right (+ = right)
    wheelOmega: number, // rad/s (+ = spinning forward)
    wheelRadius: number,
    tireLongGrip: number,
    tireLatGrip: number,
    surface: SurfaceProperties,
    out: TireForces,
    holdStatic = false,
    staticDeflection = 0,
    rutDepth = 0,
    compaction = 0,
    wetness = 0,
    tireProfile?: TireProfile,
    pressureMods?: TirePressureModifiers,
  ): TireForces {
    if (normalForce <= 1) {
      out.fx = 0;
      out.fy = 0;
      out.slipRatio = 0;
      out.slipAngleRad = 0;
      out.rollingResistanceForce = 0;
      out.frictionLimit = 0;
      out.isSliding = false;
      return out;
    }

    const vWheel = wheelOmega * wheelRadius;
    const denomLong = Math.max(Math.abs(vLong), Math.abs(vWheel), 1.35);
    const slipRatio = Math.max(-2.5, Math.min(2.5, (vWheel - vLong) / denomLong));

    const absLong = Math.abs(vLong);
    const slipAngleRad =
      absLong < 0.25 && Math.abs(vLat) < 0.25
        ? 0
        : -Math.atan2(vLat, Math.max(absLong, 0.85));

    // Soil interaction modifiers (exact 1.0 / 0.0 identity on untouched surfaces & rock/water!)
    const isDeformable =
      surface.type === 'mud' ||
      surface.type === 'dirt' ||
      surface.type === 'gravel' ||
      surface.type === 'grass';
    const rutNorm = isDeformable ? Math.min(1, rutDepth / Math.max(0.2, wheelRadius * 0.65)) : 0;

    let soilGripScale = 1.0;
    let rutLatChannelScale = 1.0;
    let extraBulldozeCrr = 0;
    let softSlipPenalty = 0;

    const mudShed = tireProfile ? tireProfile.mudShedding : 0.35;
    if (isDeformable && (rutDepth > 0.002 || compaction > 0.01)) {
      if (surface.type === 'mud') {
        // Shallow compaction firms slightly; deep churned mud turns soupy & loses peak traction
        // Mud-terrain tires shed packed mud much better than street/AT treads
        const shedResist = 1 - mudShed * 0.55;
        const compactBonus = compaction * (1 - rutNorm) * 0.05;
        const churnLoss = rutNorm * (0.14 + 0.14 * wetness) * shedResist;
        soilGripScale = Math.max(0.68, 1 + compactBonus - churnLoss);
        rutLatChannelScale = 1 + rutNorm * 0.22;
        extraBulldozeCrr = rutNorm * (0.095 + 0.045 * wetness) * (0.7 + 0.3 * shedResist);
        softSlipPenalty = (0.22 + 0.08 * wetness) * shedResist;
      } else if (surface.type === 'dirt') {
        const compactBonus = compaction * (1 - rutNorm) * 0.07;
        const churnLoss = rutNorm * (0.06 + 0.10 * wetness);
        soilGripScale = Math.max(0.78, 1 + compactBonus - churnLoss);
        rutLatChannelScale = 1 + rutNorm * 0.16;
        extraBulldozeCrr = rutNorm * (0.052 + 0.025 * wetness);
        softSlipPenalty = 0.14 + 0.06 * wetness;
      } else if (surface.type === 'gravel') {
        soilGripScale = Math.max(0.84, 1 - rutNorm * 0.10);
        rutLatChannelScale = 1 + rutNorm * 0.08;
        extraBulldozeCrr = rutNorm * 0.032;
        softSlipPenalty = 0.12;
      } else {
        // Flattened grass slightly lowers grip when wet
        soilGripScale = Math.max(0.86, 1 - compaction * (0.04 + 0.08 * wetness));
        extraBulldozeCrr = rutNorm * 0.022;
        softSlipPenalty = 0.08;
      }
    }

    const surfTireLong = tireProfile ? tireProfile.surfaceFriction[surface.type] : 1.0;
    const surfTireLat = tireProfile ? tireProfile.surfaceLateral[surface.type] : 1.0;
    const pLong = pressureMods ? pressureMods.longGripScale : 1.0;
    const pLat = pressureMods ? pressureMods.latGripScale : 1.0;

    const muLong = surface.friction * tireLongGrip * surfTireLong * pLong * soilGripScale;
    const muLat = surface.friction * tireLatGrip * surfTireLat * pLat * surface.lateralGripScale * soilGripScale * rutLatChannelScale;
    const maxLongForce = normalForce * muLong;
    const maxLatForce = normalForce * muLat;

    // Curve shapes: peak near slip ratio ~0.16, slip angle ~8-11 deg
    let fx = TireModel.pacejka(slipRatio, 7.2, maxLongForce, 1.36);
    let fy = TireModel.pacejka(slipAngleRad, 5.4, maxLatForce, 1.32);

    // Excessive wheelspin in soft soil shears loose material and drops forward thrust realistically
    const absSlip = Math.abs(slipRatio);
    if (softSlipPenalty > 0 && absSlip > 0.36 && !holdStatic) {
      const spinOver = Math.min(1, (absSlip - 0.36) / 0.85);
      fx *= 1 - softSlipPenalty * spinOver;
    }

    // At near-zero speed on a locked/braked wheel, model tread rubber elastic static hold
    // (LuGre/Dahl bristle spring-damper) strictly clamped by Coulomb limit maxLongForce:
    // holds dead still on slopes within traction and breaks away realistically beyond traction.
    if (holdStatic && absLong < 0.35) {
      const kStatic = 48.0 * normalForce;
      const cStatic = 6.2 * normalForce;
      const staticRaw = -kStatic * staticDeflection - cStatic * vLong;
      const fxStatic = Math.max(-maxLongForce, Math.min(maxLongForce, staticRaw));
      const holdBlend = absLong < 0.15 ? 1.0 : 1.0 - (absLong - 0.15) / 0.2;
      fx = fx * (1 - holdBlend) + fxStatic * holdBlend;
    }

    // At near-zero speed, add subtle viscous lateral damping to eliminate parked jitter
    if (absLong < 1.2) {
      const staticBlend = 1 - absLong / 1.2;
      const dampLat = -vLat * normalForce * 0.45 * staticBlend;
      fy = fy * (1 - staticBlend * 0.65) + dampLat;
    }

    // Combined friction ellipse clamping (never exceed physical mu * Fz)
    const nx = maxLongForce > 1 ? fx / maxLongForce : 0;
    const ny = maxLatForce > 1 ? fy / maxLatForce : 0;
    const magSq = nx * nx + ny * ny;
    let isSliding = absSlip > 0.26 || Math.abs(slipAngleRad) > 0.22;

    if (magSq > 1.0) {
      const invMag = 1 / Math.sqrt(magSq);
      // Slight friction drop when sliding past peak traction (stronger on loose soft soil)
      const slideDrop = isDeformable && softSlipPenalty > 0 ? Math.max(0.76, 0.92 - softSlipPenalty * 0.4) : 0.92;
      fx *= invMag * slideDrop;
      fy *= invMag * slideDrop;
      isSliding = true;
    }

    // Rolling resistance opposing wheel motion (stronger in mud, water, low PSI flex, and deep carved ruts!)
    // Smooth linear ramp over 0.08 m/s avoids discontinuity at zero while settling naturally without long creep.
    const tireCrrDelta = tireProfile
      ? (surface.type === 'dirt' || surface.type === 'rock' || surface.type === 'ramp'
          ? tireProfile.hardCrrDelta
          : tireProfile.softCrrDelta)
      : 0;
    const pressureCrr = pressureMods ? pressureMods.crrDelta : 0;
    const crr = Math.max(0.008, surface.rollingResistance + extraBulldozeCrr + tireCrrDelta + pressureCrr);
    const rrForce = -Math.sign(vLong) * normalForce * crr * Math.min(1, Math.abs(vLong) * 12.0);

    out.fx = fx + rrForce;
    out.fy = fy;
    out.slipRatio = slipRatio;
    out.slipAngleRad = slipAngleRad;
    out.rollingResistanceForce = Math.abs(rrForce);
    out.frictionLimit = Math.max(maxLongForce, maxLatForce);
    out.isSliding = isSliding;
    return out;
  }
}
