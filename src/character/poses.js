/**
 * Agent B - pose builders for the sugar glider animator.
 * Each function writes a full base pose into the channel object p.
 * Channels: see KEYS in animation.js.
 */
import { clamp } from '../core/util.js';

export function poseIdle(p, t) {
  const br = Math.sin(t * 1.55);
  p.hips_y = -0.036 + br * 0.006;
  p.torso_rx = 0.05 + br * 0.022;
  p.torso_rz = Math.sin(t * 0.62) * 0.025;
  p.head_rx = -0.04 - br * 0.02;
  p.head_ry = Math.sin(t * 0.47) * 0.22 + Math.sin(t * 1.1) * 0.04;
  p.head_rz = Math.sin(t * 0.71) * 0.04;
  p.earL_rz = Math.sin(t * 1.3) * 0.05 + (Math.sin(t * 0.9) > 0.93 ? 0.22 : 0);
  p.earR_rz = -Math.sin(t * 1.3 + 0.5) * 0.05 - (Math.sin(t * 0.83 + 1.3) > 0.93 ? 0.22 : 0);
  p.armL_x = -0.14 + br * 0.03; p.armL_z = 0.27 + br * 0.02; p.armL_y = 0.06;
  p.armR_x = -0.14 + br * 0.03; p.armR_z = -0.27 - br * 0.02; p.armR_y = -0.06;
  p.foreL_x = -0.42; p.foreL_z = 0.08; p.foreR_x = -0.42; p.foreR_z = -0.08;
  p.handL_x = -0.1; p.handR_x = -0.1;
  p.legL_x = -0.2; p.legR_x = -0.2;
  p.legL_z = 0.09; p.legR_z = -0.09;
  p.shinL_x = 0.42; p.shinR_x = 0.42;
  p.footL_x = -0.24; p.footR_x = -0.24;
  p.tailPitch = -0.3;
  p.tailCurl = 0.155;
  p.tailAmp = 0.09;
  p.tailSpeed = 1.6;
  p.tailYaw = 0.14;
  p.membraneSag = 0.012;
  p.membraneFlutter = 0;
}

export function poseWalk(p, ph, t) {
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const kneeL = 0.12 + 0.95 * Math.pow(Math.max(0, c), 1.5);
  const kneeR = 0.12 + 0.95 * Math.pow(Math.max(0, -c), 1.5);
  const legL = -0.62 * s - 0.04;
  const legR = 0.62 * s - 0.04;
  p.hips_y = -0.012 - 0.022 * Math.abs(s);
  p.hips_ry = 0.11 * s;
  p.hips_rz = 0.055 * s;
  p.hips_rx = 0.02;
  p.torso_ry = -0.17 * s;
  p.torso_rz = -0.05 * s;
  p.torso_rx = 0.11 + 0.02 * Math.cos(2 * ph);
  p.head_ry = 0.07 * s;
  p.head_rz = 0.04 * s;
  p.head_rx = -0.07;
  p.legL_x = legL; p.legR_x = legR;
  p.legL_z = 0.06; p.legR_z = -0.06;
  p.shinL_x = kneeL; p.shinR_x = kneeR;
  p.footL_x = -(legL + kneeL) * 0.82 - 0.04;
  p.footR_x = -(legR + kneeR) * 0.82 - 0.04;
  p.armL_x = 0.46 * s - 0.1; p.armR_x = -0.46 * s - 0.1;
  p.armL_z = 0.24; p.armR_z = -0.24;
  p.foreL_x = -0.45 - 0.25 * Math.max(0, s);
  p.foreR_x = -0.45 - 0.25 * Math.max(0, -s);
  p.foreL_z = 0.06; p.foreR_z = -0.06;
  p.earL_rz = 0.06 * Math.sin(2 * ph + 0.4);
  p.earR_rz = -0.06 * Math.sin(2 * ph + 0.4);
  p.tailPitch = -0.2;
  p.tailCurl = 0.13 + 0.03 * Math.cos(2 * ph);
  p.tailAmp = 0.15;
  p.tailSpeed = 3.3;
  p.tailYaw = 0.24 * Math.sin(ph + 0.5);
  p.membraneSag = 0.018;
  p.membraneFlutter = 0;
}

export function poseSprint(p, ph, t) {
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const lean = 1.0;
  p.hips_y = -0.21 + 0.035 * Math.sin(2 * ph + 0.4);
  p.hips_rx = lean;
  p.hips_ry = 0.09 * s;
  p.hips_rz = 0.07 * s;
  p.hips_z = 0.02;
  p.torso_rx = 0.12 + 0.08 * Math.sin(2 * ph);
  p.torso_ry = -0.12 * s;
  p.torso_rz = -0.05 * s;
  p.head_rx = -1.02 + 0.05 * Math.sin(2 * ph);
  p.head_ry = 0.05 * s;
  // forelegs reach and pull, alternating
  const reach = 0.42 * s;
  p.armL_x = -2.08 + reach; p.armR_x = -2.08 - reach;
  p.armL_z = 0.17; p.armR_z = -0.17;
  p.armL_y = -0.06; p.armR_y = 0.06;
  p.foreL_x = 0.8 + 0.3 * s; p.foreR_x = 0.8 - 0.3 * s;
  p.foreL_z = 0.04; p.foreR_z = -0.04;
  p.handL_x = 0.35; p.handR_x = 0.35;
  // hind legs bound together with a slight offset
  const swing = 0.5 * Math.sin(ph + 0.35);
  const legL = -0.34 - swing;
  const legR = -0.34 + swing;
  const kL = 1.1 + 0.35 * Math.cos(ph + 0.35);
  const kR = 1.1 - 0.35 * Math.cos(ph + 0.35);
  p.legL_x = legL; p.legR_x = legR;
  p.legL_z = 0.07; p.legR_z = -0.07;
  p.shinL_x = kL; p.shinR_x = kR;
  p.footL_x = -(lean + legL + kL) * 0.78 - 0.1;
  p.footR_x = -(lean + legR + kR) * 0.78 - 0.1;
  p.tailPitch = 0.15;
  p.tailCurl = 0.02 + 0.04 * Math.sin(2 * ph);
  p.tailAmp = 0.11;
  p.tailSpeed = 6.5;
  p.tailYaw = 0.13 * Math.sin(ph);
  p.earL_rz = -0.12; p.earR_rz = 0.12;
  p.membraneSag = 0.03;
  p.membraneFlutter = 0;
}

export function poseJump(p, t) {
  p.hips_y = 0.015;
  p.hips_rx = 0.1;
  p.torso_rx = 0.12;
  p.head_rx = -0.3;
  p.armL_x = -0.5; p.armR_x = -0.5;
  p.armL_z = 0.95; p.armR_z = -0.95;
  p.foreL_x = -0.45; p.foreR_x = -0.45;
  p.legL_x = -0.62; p.legR_x = -0.32;
  p.legL_z = 0.22; p.legR_z = -0.22;
  p.shinL_x = 1.0; p.shinR_x = 0.62;
  p.footL_x = 0.45; p.footR_x = 0.42;
  p.earL_rz = -0.14; p.earR_rz = 0.14;
  p.tailPitch = 0.05;
  p.tailCurl = 0.2;
  p.tailAmp = 0.12;
  p.tailSpeed = 4.2;
  p.membraneSag = 0.03;
  p.membraneFlutter = 0;
}

export function poseFall(p, t) {
  const osc = Math.sin(t * 9);
  p.hips_y = 0.01;
  p.hips_rx = 0.18;
  p.torso_rx = -0.12;
  p.head_rx = 0.22;
  p.armL_x = -0.28; p.armR_x = -0.28;
  p.armL_z = 1.28 + osc * 0.05; p.armR_z = -1.28 - osc * 0.05;
  p.foreL_z = 0.12; p.foreR_z = -0.12;
  p.foreL_x = -0.12; p.foreR_x = -0.12;
  p.legL_x = 0.05; p.legR_x = 0.05;
  p.legL_z = 0.6 + osc * 0.04; p.legR_z = -0.6 - osc * 0.04;
  p.shinL_x = 0.4; p.shinR_x = 0.4;
  p.footL_x = 0.45; p.footR_x = 0.45;
  p.earL_rz = -0.16; p.earR_rz = 0.16;
  p.tailPitch = 0.05;
  p.tailCurl = 0.1;
  p.tailAmp = 0.22;
  p.tailSpeed = 5.5;
  p.membraneSag = 0.035;
  p.membraneFlutter = 0.009;
}

export function poseGlide(p, t) {
  const osc = Math.sin(t * 3.1);
  const osc2 = Math.sin(t * 3.1 + 0.7);
  p.hips_y = 0.03 + 0.012 * Math.sin(t * 2.0);
  p.hips_rx = 0.7;
  p.hips_rz = osc * 0.045;
  p.hips_ry = Math.sin(t * 1.3) * 0.04;
  p.torso_rx = 0.14;
  p.torso_rz = -osc * 0.03;
  p.head_rx = -0.66;
  p.head_ry = Math.sin(t * 1.1) * 0.06;
  p.armL_x = -0.42; p.armR_x = -0.42;
  p.armL_z = 1.52 + osc * 0.07; p.armR_z = -1.52 - osc * 0.07;
  p.armL_y = 0.05; p.armR_y = -0.05;
  p.foreL_x = -0.06; p.foreR_x = -0.06;
  p.foreL_z = 0.16 + osc2 * 0.06; p.foreR_z = -0.16 - osc2 * 0.06;
  p.handL_x = -0.15; p.handR_x = -0.15;
  p.legL_x = 0.36; p.legR_x = 0.36;
  p.legL_z = 1.04 + osc2 * 0.05; p.legR_z = -1.04 - osc2 * 0.05;
  p.shinL_x = 0.24; p.shinR_x = 0.24;
  p.footL_x = 0.6; p.footR_x = 0.6;
  p.earL_rz = -0.16 + osc * 0.03; p.earR_rz = 0.16 - osc * 0.03;
  p.tailPitch = 0.04;
  p.tailCurl = 0.1;
  p.tailAmp = 0.19;
  p.tailSpeed = 5.0;
  p.tailYaw = 0.2 * Math.sin(t * 1.6);
  p.membraneSag = 0.06;
  p.membraneFlutter = 0.032 + 0.008 * Math.sin(t * 2.2);
}

export function poseClimb(p, ph, t) {
  const a = Math.sin(ph);
  const b = Math.sin(ph + Math.PI);
  p.hips_y = -0.05 + 0.02 * Math.sin(2 * ph);
  p.hips_z = 0.03;
  p.hips_rx = 0.06;
  p.hips_rz = 0.06 * a;
  p.torso_rx = 0.14;
  p.torso_ry = 0.1 * a;
  p.torso_rz = -0.06 * a;
  p.head_rx = -0.42;
  p.head_ry = 0.12 * Math.sin(ph * 0.5);
  // alternating overhead reach / pull
  p.armL_x = -2.32 + 0.5 * a; p.armR_x = -2.32 + 0.5 * b;
  p.armL_z = 0.42 + 0.16 * a; p.armR_z = -0.42 - 0.16 * b;
  p.armL_y = 0.12; p.armR_y = -0.12;
  p.foreL_x = -0.7 - 0.4 * a; p.foreR_x = -0.7 - 0.4 * b;
  p.foreL_z = 0.12; p.foreR_z = -0.12;
  p.handL_x = 0.3; p.handR_x = 0.3;
  // knees out and up, paw scramble
  p.legL_x = -1.02 + 0.5 * b; p.legR_x = -1.02 + 0.5 * a;
  p.legL_z = 0.46 + 0.12 * b; p.legR_z = -0.46 - 0.12 * a;
  p.shinL_x = 1.2 - 0.4 * b; p.shinR_x = 1.2 - 0.4 * a;
  p.footL_x = 0.4 - 0.2 * b; p.footR_x = 0.4 - 0.2 * a;
  p.earL_rz = -0.08; p.earR_rz = 0.08;
  p.tailPitch = 0.02;
  p.tailCurl = 0.2;
  p.tailAmp = 0.24;
  p.tailSpeed = 4.2;
  p.tailYaw = 0.3 * Math.sin(ph * 0.5);
  p.membraneSag = 0.016;
  p.membraneFlutter = 0;
}

export function poseDead(p, t) {
  p.hips_y = -0.26;
  p.hips_rx = 0.12;
  p.hips_ry = 0.25;
  p.hips_rz = -1.42;
  p.torso_rx = 0.1;
  p.torso_rz = 0.16;
  p.head_rx = 0.22;
  p.head_rz = 0.25;
  p.head_ry = -0.2;
  p.armL_x = -0.3; p.armL_z = 0.55; p.armL_y = 0.3;
  p.armR_x = 0.25; p.armR_z = -1.0; p.armR_y = -0.3;
  p.foreL_x = -0.5; p.foreR_x = -0.3;
  p.foreL_z = 0.2;
  p.handL_x = 0.2; p.handR_x = 0.1;
  p.legL_x = -0.5; p.legR_x = -0.18;
  p.legL_z = 0.22; p.legR_z = -0.18;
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
