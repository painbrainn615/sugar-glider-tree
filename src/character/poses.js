/**
 * Pose builders for the sugar glider animator (polish round).
 * Each function writes a full base pose into the channel object p.
 * Channels: see KEYS in animation.js.
 *
 * Rig conventions (rigid groups, forward = +Z, hanging limbs along -Y):
 *  - arm/leg rotation.x negative swings a limb forward, positive swings it back
 *  - armL.z positive / armR.z negative spreads the arms out to the sides
 *  - legL.z positive / legR.z negative spreads the legs out to the sides
 *  - foreArm.x negative bends the elbow; shin.x positive bends the knee
 *  - hips.x positive pitches the body forward (nose down)
 *  - head.x negative lifts the head to look ahead
 */
import { clamp } from '../core/util.js';

export function poseIdle(p, t) {
  const br = Math.sin(t * 1.7);
  const br2 = Math.sin(t * 1.7 - 0.6);
  const sway = Math.sin(t * 0.55);
  const look = Math.sin(t * 0.42);
  p.hips_y = -0.03 + br * 0.007;
  p.hips_rz = sway * 0.035;
  p.hips_ry = sway * 0.05;
  p.hips_rx = 0.02;
  p.torso_rx = 0.04 + br2 * 0.022;
  p.torso_rz = -sway * 0.03;
  p.torso_ry = -sway * 0.03;
  p.head_rx = -0.03 - br * 0.025;
  p.head_ry = look * 0.26 + Math.sin(t * 1.05) * 0.04;
  p.head_rz = sway * 0.06;
  p.earL_rz = Math.sin(t * 1.25) * 0.05 + (Math.sin(t * 0.9) > 0.93 ? 0.22 : 0);
  p.earR_rz = -Math.sin(t * 1.25 + 0.5) * 0.05 - (Math.sin(t * 0.83 + 1.3) > 0.93 ? 0.22 : 0);
  p.earL_rx = Math.sin(t * 0.8) * 0.03;
  p.earR_rx = -Math.sin(t * 0.8 + 0.4) * 0.03;
  p.armL_x = -0.16 + br * 0.035; p.armL_z = 0.3 + br * 0.025; p.armL_y = 0.06;
  p.armR_x = -0.16 + br * 0.035; p.armR_z = -0.3 - br * 0.025; p.armR_y = -0.06;
  p.foreL_x = -0.46; p.foreL_z = 0.08; p.foreR_x = -0.46; p.foreR_z = -0.08;
  p.handL_x = -0.1; p.handR_x = -0.1;
  p.legL_x = -0.16; p.legR_x = -0.16;
  p.legL_z = 0.1; p.legR_z = -0.1;
  p.shinL_x = 0.38; p.shinR_x = 0.38;
  p.footL_x = -0.22; p.footR_x = -0.22;
  p.tailPitch = -0.24 + Math.sin(t * 0.9) * 0.05;
  p.tailCurl = 0.17;
  p.tailAmp = 0.11;
  p.tailSpeed = 1.5;
  p.tailYaw = 0.2 * Math.sin(t * 0.7);
  p.membraneSag = 0.01;
  p.membraneFlutter = 0;
}

export function poseWalk(p, ph, t) {
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const bob = Math.abs(Math.sin(ph));
  const kneeL = 0.14 + 0.95 * Math.pow(Math.max(0, c), 1.5);
  const kneeR = 0.14 + 0.95 * Math.pow(Math.max(0, -c), 1.5);
  const legL = -0.64 * s - 0.06;
  const legR = 0.64 * s - 0.06;
  p.hips_y = -0.02 - 0.03 * bob + 0.012;
  p.hips_ry = 0.12 * s;
  p.hips_rz = 0.06 * s;
  p.hips_rx = 0.04;
  p.torso_ry = -0.18 * s;
  p.torso_rz = -0.055 * s;
  p.torso_rx = 0.12 + 0.025 * Math.cos(2 * ph);
  p.torso_rz = -0.055 * s;
  p.head_ry = 0.08 * s;
  p.head_rz = 0.05 * s;
  p.head_rx = -0.09 - 0.03 * Math.cos(2 * ph);
  p.legL_x = legL; p.legR_x = legR;
  p.legL_z = 0.07; p.legR_z = -0.07;
  p.shinL_x = kneeL; p.shinR_x = kneeR;
  p.footL_x = -(legL + kneeL) * 0.82 - 0.04;
  p.footR_x = -(legR + kneeR) * 0.82 - 0.04;
  p.armL_x = 0.5 * s - 0.12; p.armR_x = -0.5 * s - 0.12;
  p.armL_z = 0.3; p.armR_z = -0.3;
  p.foreL_x = -0.48 - 0.28 * Math.max(0, s);
  p.foreR_x = -0.48 - 0.28 * Math.max(0, -s);
  p.foreL_z = 0.06; p.foreR_z = -0.06;
  p.earL_rz = 0.07 * Math.sin(2 * ph + 0.4) + 0.04 * bob;
  p.earR_rz = -0.07 * Math.sin(2 * ph + 0.4) - 0.04 * bob;
  p.tailPitch = -0.18;
  p.tailCurl = 0.14 + 0.035 * Math.cos(2 * ph);
  p.tailAmp = 0.16;
  p.tailSpeed = 3.4;
  p.tailYaw = 0.26 * Math.sin(ph + 0.5);
  p.membraneSag = 0.016;
  p.membraneFlutter = 0;
}

export function poseSprint(p, ph, t) {
  // all-fours bounding gallop
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const bound = Math.sin(2 * ph + 0.3);
  const lean = 0.96;
  p.hips_y = -0.2 + 0.05 * bound;
  p.hips_rx = lean;
  p.hips_ry = 0.08 * s;
  p.hips_rz = 0.06 * s;
  p.hips_z = 0.02;
  p.torso_rx = 0.14 + 0.09 * Math.sin(2 * ph);
  p.torso_ry = -0.11 * s;
  p.torso_rz = -0.05 * s;
  p.head_rx = -0.9 + 0.06 * Math.sin(2 * ph);
  p.head_ry = 0.05 * s;
  p.head_rz = 0.03 * s;
  // forelegs reach and pull, alternating
  const reach = 0.46 * s;
  p.armL_x = -2.02 + reach; p.armR_x = -2.02 - reach;
  p.armL_z = 0.2; p.armR_z = -0.2;
  p.armL_y = -0.04; p.armR_y = 0.04;
  p.foreL_x = 0.72 + 0.34 * c; p.foreR_x = 0.72 - 0.34 * c;
  p.foreL_z = 0.05; p.foreR_z = -0.05;
  p.handL_x = 0.32; p.handR_x = 0.32;
  // hind legs bound together with a slight offset
  const swing = 0.52 * Math.sin(ph + 0.35);
  const legL = -0.3 - swing;
  const legR = -0.3 + swing;
  const kL = 1.05 + 0.4 * Math.cos(ph + 0.35);
  const kR = 1.05 - 0.4 * Math.cos(ph + 0.35);
  p.legL_x = legL; p.legR_x = legR;
  p.legL_z = 0.08; p.legR_z = -0.08;
  p.shinL_x = kL; p.shinR_x = kR;
  p.footL_x = -(lean + legL + kL) * 0.78 - 0.1;
  p.footR_x = -(lean + legR + kR) * 0.78 - 0.1;
  p.tailPitch = 0.12 + 0.08 * bound;
  p.tailCurl = 0.025 + 0.05 * Math.sin(2 * ph);
  p.tailAmp = 0.12;
  p.tailSpeed = 6.8;
  p.tailYaw = 0.14 * Math.sin(ph);
  p.earL_rz = -0.14; p.earR_rz = 0.14;
  p.earL_rx = 0.12; p.earR_rx = 0.12;
  p.membraneSag = 0.028;
  p.membraneFlutter = 0.006;
}

export function poseJump(p, t) {
  const rise = Math.sin(t * 6) * 0.02;
  p.hips_y = 0.02 + rise;
  p.hips_rx = 0.08;
  p.torso_rx = 0.1;
  p.head_rx = -0.32;
  p.armL_x = -0.62; p.armR_x = -0.62;
  p.armL_z = 0.95; p.armR_z = -0.95;
  p.foreL_x = -0.42; p.foreR_x = -0.42;
  p.legL_x = -0.64; p.legR_x = -0.34;
  p.legL_z = 0.24; p.legR_z = -0.24;
  p.shinL_x = 1.02; p.shinR_x = 0.64;
  p.footL_x = 0.46; p.footR_x = 0.42;
  p.earL_rz = -0.16; p.earR_rz = 0.16;
  p.tailPitch = 0.0;
  p.tailCurl = 0.2;
  p.tailAmp = 0.13;
  p.tailSpeed = 4.2;
  p.membraneSag = 0.03;
  p.membraneFlutter = 0.004;
}

export function poseFall(p, t) {
  const osc = Math.sin(t * 9);
  p.hips_y = 0.01;
  p.hips_rx = 0.16;
  p.torso_rx = -0.1;
  p.head_rx = 0.18;
  p.armL_x = -0.24; p.armR_x = -0.24;
  p.armL_z = 1.26 + osc * 0.05; p.armR_z = -1.26 - osc * 0.05;
  p.foreL_z = 0.12; p.foreR_z = -0.12;
  p.foreL_x = -0.12; p.foreR_x = -0.12;
  p.legL_x = 0.04; p.legR_x = 0.04;
  p.legL_z = 0.58 + osc * 0.04; p.legR_z = -0.58 - osc * 0.04;
  p.shinL_x = 0.4; p.shinR_x = 0.4;
  p.footL_x = 0.45; p.footR_x = 0.45;
  p.earL_rz = -0.18; p.earR_rz = 0.18;
  p.tailPitch = 0.06;
  p.tailCurl = 0.08;
  p.tailAmp = 0.24;
  p.tailSpeed = 5.5;
  p.membraneSag = 0.04;
  p.membraneFlutter = 0.011;
}

export function poseGlide(p, t) {
  // spread like the reference photo: arms out and slightly forward, legs wide and back
  const osc = Math.sin(t * 3.1);
  const osc2 = Math.sin(t * 3.1 + 0.7);
  const gust = Math.sin(t * 1.7);
  p.hips_y = 0.035 + 0.014 * Math.sin(t * 2.0);
  p.hips_rx = 0.68 + osc2 * 0.02;
  p.hips_rz = osc * 0.05;
  p.hips_ry = Math.sin(t * 1.3) * 0.045;
  p.torso_rx = 0.12;
  p.torso_rz = -osc * 0.035;
  p.head_rx = -0.62 + gust * 0.04;
  p.head_ry = Math.sin(t * 1.1) * 0.07;
  p.head_rz = -osc * 0.03;
  p.armL_x = -0.46; p.armR_x = -0.46;
  p.armL_z = 1.54 + osc * 0.08; p.armR_z = -1.54 - osc * 0.08;
  p.armL_y = 0.06; p.armR_y = -0.06;
  p.foreL_x = -0.05; p.foreR_x = -0.05;
  p.foreL_z = 0.14 + osc2 * 0.07; p.foreR_z = -0.14 - osc2 * 0.07;
  p.handL_x = -0.2; p.handR_x = -0.2;
  p.handL_z = 0.15; p.handR_z = -0.15;
  p.legL_x = 0.34; p.legR_x = 0.34;
  p.legL_z = 1.06 + osc2 * 0.06; p.legR_z = -1.06 - osc2 * 0.06;
  p.shinL_x = 0.2; p.shinR_x = 0.2;
  p.footL_x = 0.62; p.footR_x = 0.62;
  p.earL_rz = -0.18 + osc * 0.04; p.earR_rz = 0.18 - osc * 0.04;
  p.earL_rx = 0.1; p.earR_rx = 0.1;
  p.tailPitch = 0.06 + gust * 0.05;
  p.tailCurl = 0.09;
  p.tailAmp = 0.2;
  p.tailSpeed = 5.0;
  p.tailYaw = 0.22 * Math.sin(t * 1.6);
  p.membraneSag = 0.064;
  p.membraneFlutter = 0.034 + 0.01 * Math.sin(t * 2.2) + 0.006 * gust;
}

export function poseClimb(p, ph, t) {
  const a = Math.sin(ph);
  const b = Math.sin(ph + Math.PI);
  p.hips_y = -0.05 + 0.02 * Math.sin(2 * ph);
  p.hips_z = 0.035;
  p.hips_rx = 0.08;
  p.hips_rz = 0.06 * a;
  p.torso_rx = 0.14;
  p.torso_ry = 0.1 * a;
  p.torso_rz = -0.06 * a;
  p.head_rx = -0.46;
  p.head_ry = 0.14 * Math.sin(ph * 0.5);
  p.head_rz = 0.05 * a;
  // alternating overhead reach / pull
  p.armL_x = -2.3 + 0.52 * a; p.armR_x = -2.3 + 0.52 * b;
  p.armL_z = 0.44 + 0.16 * a; p.armR_z = -0.44 - 0.16 * b;
  p.armL_y = 0.12; p.armR_y = -0.12;
  p.foreL_x = -0.68 - 0.42 * a; p.foreR_x = -0.68 - 0.42 * b;
  p.foreL_z = 0.12; p.foreR_z = -0.12;
  p.handL_x = 0.3; p.handR_x = 0.3;
  // knees out and up, paw scramble
  p.legL_x = -1.0 + 0.52 * b; p.legR_x = -1.0 + 0.52 * a;
  p.legL_z = 0.48 + 0.12 * b; p.legR_z = -0.48 - 0.12 * a;
  p.shinL_x = 1.18 - 0.4 * b; p.shinR_x = 1.18 - 0.4 * a;
  p.footL_x = 0.4 - 0.2 * b; p.footR_x = 0.4 - 0.2 * a;
  p.earL_rz = -0.08; p.earR_rz = 0.08;
  p.tailPitch = 0.02;
  p.tailCurl = 0.2;
  p.tailAmp = 0.24;
  p.tailSpeed = 4.2;
  p.tailYaw = 0.3 * Math.sin(ph * 0.5);
  p.membraneSag = 0.014;
  p.membraneFlutter = 0;
}

export function poseDead(p, t) {
  p.hips_y = -0.26;
  p.hips_rx = 0.12;
  p.hips_ry = 0.25;
  p.hips_rz = -1.4;
  p.torso_rx = 0.1;
  p.torso_rz = 0.16;
  p.head_rx = 0.22;
  p.head_rz = 0.25;
  p.head_ry = -0.2;
  p.armL_x = -0.3; p.armL_z = 0.6; p.armL_y = 0.3;
  p.armR_x = 0.25; p.armR_z = -1.0; p.armR_y = -0.3;
  p.foreL_x = -0.5; p.foreR_x = -0.3;
  p.foreL_z = 0.2;
  p.handL_x = 0.2; p.handR_x = 0.1;
  p.legL_x = -0.5; p.legR_x = -0.18;
  p.legL_z = 0.24; p.legR_z = -0.18;
  p.shinL_x = 0.75; p.shinR_x = 0.35;
  p.footL_x = 0.35; p.footR_x = 0.3;
  p.earL_rz = -0.3; p.earR_rz = 0.3;
  p.tailPitch = -0.28;
  p.tailCurl = -0.02;
  p.tailAmp = 0.03;
  p.tailSpeed = 1.0;
  p.membraneSag = 0.02;
  p.membraneFlutter = 0;
}
