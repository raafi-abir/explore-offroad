import type { SurfaceProperties } from '../physics/SurfaceManager';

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

    const muLong = surface.friction * tireLongGrip;
    const muLat = surface.friction * tireLatGrip * surface.lateralGripScale;
    const maxLongForce = normalForce * muLong;
    const maxLatForce = normalForce * muLat;

    // Curve shapes: peak near slip ratio ~0.16, slip angle ~8-11 deg
    let fx = TireModel.pacejka(slipRatio, 7.2, maxLongForce, 1.36);
    let fy = TireModel.pacejka(slipAngleRad, 5.4, maxLatForce, 1.32);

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
    let isSliding = Math.abs(slipRatio) > 0.26 || Math.abs(slipAngleRad) > 0.22;

    if (magSq > 1.0) {
      const invMag = 1 / Math.sqrt(magSq);
      // Slight friction drop when sliding past peak traction
      const slideDrop = 0.92;
      fx *= invMag * slideDrop;
      fy *= invMag * slideDrop;
      isSliding = true;
    }

    // Rolling resistance opposing wheel motion (stronger in mud & water)
    // Smooth linear ramp over 0.08 m/s avoids discontinuity at zero while settling naturally without long creep.
    const crr = surface.rollingResistance;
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
