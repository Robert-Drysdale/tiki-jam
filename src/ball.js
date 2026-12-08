// Ball state machine: free (loose/in flight) -> carried -> free -> hoop -> carried ...
import * as THREE from 'three';
import { config as C } from './config.js';

export class Ball {
  constructor(scene) {
    this.pos = new THREE.Vector3(0, 4, 0);
    this.vel = new THREE.Vector3();
    this.state = 'free';     // 'free' | 'carried' | 'hoop'
    this.owner = null;       // Player when carried
    this.hoop = null;        // hoop when held
    this.lastTeam = null;    // team that last threw/touched it (scores on entry)
    this.lastThrower = null;
    this.throwTime = 0;
    this.squash = 0;

    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0xe8590c, roughness: 0.6 }));
    this.mesh.castShadow = false; // the blob below is the ball's only shadow (straight down = reads height)
    this.mesh.scale.setScalar(C.ballRadius);
    scene.add(this.mesh);

    // Ground shadow blob so height reads clearly in iso view
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(1, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
    scene.add(this.blob);
  }

  tipOff() {
    this.state = 'free'; this.owner = null; this.hoop = null;
    this.lastTeam = null; this.lastThrower = null;
    this.pos.set(0, 5, 0);
    this.vel.set((Math.random() - 0.5) * 1.5, 4, (Math.random() - 0.5) * 1.5);
  }

  giveTo(player) {
    if (this.hoop) { this.hoop.holding = null; this.hoop.holdTime = 0; this.hoop = null; }
    this.state = 'carried';
    this.owner = player;
    this.lastTeam = player.team;
    this.vel.set(0, 0, 0);
  }

  release(vel, thrower, now) {
    this.state = 'free';
    this.owner = null;
    this.vel.copy(vel);
    this.lastThrower = thrower;
    this.lastTeam = thrower ? thrower.team : this.lastTeam;
    this.throwTime = now;
  }

  sinkInto(hoop) {
    this.state = 'hoop';
    this.hoop = hoop;
    hoop.holding = this.lastTeam;
    hoop.holdTime = 0;
    this.vel.set(0, 0, 0);
    this.pos.copy(hoop.pos); this.pos.y -= 0.28;
  }

  render(t) {
    const r = C.ballRadius;
    this.mesh.position.copy(this.pos);
    if (this.state === 'hoop') {
      // Jitter harder the longer it's held (reads as "straining to hold on")
      const strain = C.maxHoldTime > 0 ? this.hoop.holdTime / C.maxHoldTime : 0.15;
      this.mesh.position.x += Math.sin(t * 60) * 0.02 * strain;
      this.mesh.position.z += Math.cos(t * 53) * 0.02 * strain;
    }
    this.squash = Math.max(0, this.squash - 0.12);
    this.mesh.scale.set(r * (1 + this.squash * 0.4), r * (1 - this.squash * 0.5), r * (1 + this.squash * 0.4));
    this.blob.position.set(this.pos.x, 0.015, this.pos.z);
    const hgt = Math.max(0, this.pos.y - r);
    this.blob.scale.setScalar(r * (1.1 + hgt * 0.08));
    this.blob.material.opacity = Math.max(0.08, 0.32 - hgt * 0.04);
  }
}
