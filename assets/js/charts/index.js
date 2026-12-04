/* Classic entry point for the page plug-in loader. All imports are local. */
(function () {
  'use strict';
  const entry = document.currentScript.src;
  import(new URL('charts.js', entry).href).then(module => module.registerWithCore()).catch(() => {
    console.error('Result explorers could not be initialized.');
  });
})();
