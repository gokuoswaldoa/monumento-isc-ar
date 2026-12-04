(() => {
  const markerHold = 350;
  const lookStep = Math.PI / 4;
  const ineOnly = new URLSearchParams(location.search).get('modo') === 'ine';
  const scanMessage = ineOnly
    ? 'Apunta al patrón impreso o dibujado de la INE, incluido el borde negro.'
    : 'Apunta a un patrón completo, incluido el borde negro.';
  const byId = (id) => document.getElementById(id);
  const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x));

  if (ineOnly) document.addEventListener('DOMContentLoaded', () => {
    document.title = 'INE · Realidad aumentada';
    byId('experience-title').textContent = 'Credencial para votar · Demostración AR';
    byId('monument-controls').hidden = true;
    byId('all-patterns').hidden = false;
  }, { once: true });

  if (!window.AFRAME || window.arScriptError) {
    document.addEventListener('DOMContentLoaded', () => {
      byId('status').textContent = 'No se pudo cargar el detector. Revisa tu conexión y recarga.';
    }, { once: true });
    return;
  }

  AFRAME.registerComponent('track-patterns', {
    init() {
      this.markers = Array.from(this.el.querySelectorAll(ineOnly ? 'a-marker[data-target="ine"]' : 'a-marker'));
      this.pose = byId('pose').object3D;
      const group = (id) => byId(id).object3D;
      this.contents = { monument: group('monument-content'), ine: group('ine-content') };
      this.rises = { monument: group('monument-rise'), ine: group('ine-rise') };
      this.yaw = group('monument-yaw');
      this.tilt = group('monument-tilt');
      this.status = byId('status');
      this.monumentButtons = byId('monument-controls').querySelectorAll('button');
      this.ineControls = byId('ine-controls');
      this.detail = byId('detail');
      this.dragSurface = byId('drag-surface');
      this.ready = false;
      this.loadFailed = false;
      this.activeMarker = null;
      this.activeTarget = null;
      this.lastSeen = -Infinity;
      this.visibleSince = null;
      this.configureOrbit();
      this.configureTopics();
      if (ineOnly) this.status.textContent = scanMessage;
      else this.loadMonument();
      window.addEventListener('camera-error', () => {
        this.status.textContent = 'Revisa el permiso de cámara en Safari.';
      });
      if (!window.isSecureContext || location.protocol === 'file:') {
        this.status.textContent = 'Abre la página publicada en HTTPS para usar la cámara.';
      }
    },

    loadMonument() {
      const model = byId('monument');
      const sources = ['./monumento_isc_ligero.glb', './monumento_isc.glb'];
      let index = 0;
      const load = () => {
        model.setAttribute('gltf-model', `url(${new URL(sources[index], location.href).href})`);
      };
      model.addEventListener('model-loaded', () => { this.ready = true; });
      model.addEventListener('model-error', () => {
        index += 1;
        if (index < sources.length) load();
        else {
          this.loadFailed = true;
          if (this.activeMarker?.dataset.target === 'monument') this.status.textContent =
            'No se pudo cargar el modelo del monumento. Recarga con Wi-Fi.';
        }
      });
      if (window.isSecureContext && location.protocol !== 'file:') load();
    },

    configureOrbit() {
      const rotate = (horizontal, vertical = 0) => {
        this.yaw.rotation.y += horizontal;
        this.tilt.rotation.x = clamp(this.tilt.rotation.x + vertical, Math.PI / 2.4);
      };
      byId('left').addEventListener('click', () => rotate(-lookStep));
      byId('right').addEventListener('click', () => rotate(lookStep));
      byId('reset').addEventListener('click', () => {
        this.yaw.rotation.y = this.tilt.rotation.x = 0;
      });
      byId('replay').addEventListener('click', () => { this.visibleSince = null; });

      let pointer = null;
      this.dragSurface.addEventListener('pointerdown', (e) => {
        if (pointer || e.button !== 0) return;
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.dragSurface.setPointerCapture(e.pointerId);
      });
      this.dragSurface.addEventListener('pointermove', (e) => {
        if (pointer?.id !== e.pointerId) return;
        rotate((e.clientX - pointer.x) * 0.012, (e.clientY - pointer.y) * 0.010);
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      });
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        this.dragSurface.addEventListener(event, (e) => {
          if (pointer?.id === e.pointerId) pointer = null;
        });
      }
    },

    configureTopics() {
      const buttons = [...this.ineControls.querySelectorAll('button')];
      const select = (topic) => {
        for (const button of buttons) {
          const active = button.dataset.topic === topic;
          button.setAttribute('aria-pressed', String(active));
          byId(button.dataset.topic).object3D.visible = active;
        }
        this.detail.textContent = fichaIne[topic].detalle;
      };
      for (const button of buttons) {
        button.addEventListener('click', () => select(button.dataset.topic));
      }
      select('photo');
    },

    showTarget(target) {
      if (target === this.activeTarget) return;
      this.activeTarget = target;
      this.visibleSince = null;
      const monument = target === 'monument';
      const ine = target === 'ine';
      this.pose.visible = monument || ine;
      this.contents.monument.visible = monument;
      this.contents.ine.visible = ine;
      for (const button of this.monumentButtons) button.disabled = !monument;
      this.dragSurface.hidden = !monument;
      this.ineControls.hidden = this.detail.hidden = !ine;
      this.status.textContent = monument
        ? 'Monumento detectado. Arrastra sobre el video para girarlo e inclinarlo.'
        : ine ? 'Patrón de la INE detectado. Elige una parte para explorarla.' : scanMessage;
    },

    tick(time, delta) {
      const isTracked = (marker) => marker?.object3D.visible && marker.object3D.position.lengthSq() > 0;
      const found = isTracked(this.activeMarker) ? this.activeMarker : this.markers.find(isTracked);
      if (found) {
        const src = found.object3D;
        if (found !== this.activeMarker || time - this.lastSeen > markerHold) {
          this.pose.position.copy(src.position);
          this.pose.quaternion.copy(src.quaternion);
          this.pose.scale.copy(src.scale);
        } else {
          const alpha = 1 - Math.exp(-Math.min(delta || 16, 50) / 92);
          this.pose.position.lerp(src.position, alpha);
          this.pose.quaternion.slerp(src.quaternion, alpha);
          this.pose.scale.lerp(src.scale, alpha);
        }
        this.activeMarker = found;
        this.lastSeen = time;
      }
      if (!this.activeMarker || time - this.lastSeen > markerHold) {
        this.activeMarker = null;
        this.showTarget(null);
        if (this.status.textContent.startsWith('Patrón detectado.') ||
            this.status.textContent.startsWith('No se pudo cargar el modelo')) this.status.textContent = scanMessage;
        return;
      }

      const target = this.activeMarker.dataset.target;
      if (target === 'monument' && !this.ready) {
        this.showTarget(null);
        this.status.textContent = this.loadFailed
          ? 'No se pudo cargar el modelo del monumento. Recarga con Wi-Fi.'
          : 'Patrón detectado. Cargando el monumento…';
        return;
      }

      this.showTarget(target);
      this.visibleSince ??= time;
      const rise = this.rises[target];
      const progress = Math.min((time - this.visibleSince) / (target === 'monument' ? 1500 : 950), 1);
      const reveal = Math.min(progress / 0.72, 1);
      const grow = reveal ** 2 * (3 - 2 * reveal);
      const lift = Math.sin(Math.PI * Math.sqrt(progress)) * (1 - progress);
      rise.position.y = -0.32 * (1 - grow) + 0.88 * lift;
      rise.rotation.y = -0.65 * (1 - grow);
      rise.scale.setScalar(0.07 + 0.93 * grow);
    }
  });
})();
