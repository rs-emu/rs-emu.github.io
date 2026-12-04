/* SPDX-License-Identifier: Apache-2.0 */
/* The page core owns visibility; this entry loads the player only at its mount. */
(function () {
  'use strict';
  const entry = new URL(document.currentScript.src);
  const appURL = new URL('../../../playground/app.js', entry);
  const styleURL = new URL('../../../playground/styles.css', entry);
  const dataBase = new URL('../../../data/playground/', entry);
  let resources;

  function load() {
    if (!resources) {
      const styles = new Promise((resolve, reject) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = styleURL.href;
        link.onload = resolve;
        link.onerror = () => { link.remove(); reject(new Error('Player styles could not be loaded.')); };
        document.head.append(link);
      });
      resources = Promise.all([import(appURL.href), styles]).catch(error => {
        resources = undefined;
        throw error;
      });
    }
    return resources;
  }

  async function mount(el, ctx = {}) {
    el.setAttribute('aria-busy', 'true');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = 'Loading recorded Studio runs…';
    el.replaceChildren(status);
    try {
      const [app] = await load();
      return await app.mount(el, {
        dataBase,
        reducedMotion: ctx.reducedMotion,
        bus: ctx.bus,
      });
    } catch (_) {
      status.textContent = 'The recorded runs could not be loaded.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry loading';
      retry.addEventListener('click', () => mount(el, ctx), {once: true});
      const standalone = document.createElement('a');
      standalone.href = new URL('../../../playground/', entry).href;
      standalone.textContent = 'Open Studio playground';
      el.replaceChildren(status, retry, document.createTextNode(' '), standalone);
    } finally {
      el.removeAttribute('aria-busy');
    }
  }

  if (window.RSEmu) window.RSEmu.register('playground', mount);
  else (window.RSEmuQueue = window.RSEmuQueue || []).push(['playground', mount]);
}());
