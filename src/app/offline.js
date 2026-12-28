// The copy of the app on the phone, made by app/sw.js.

/** Which version is running, for example "a1b2c3d4". */
export async function appVersion() {
  try {
    return (await (await fetch('version.txt')).text()).trim();
  } catch {
    return 'unknown';
  }
}

/** Shows `button` when a new version has been downloaded. A tap starts it. */
export async function watchForUpdate(button) {
  if (!('serviceWorker' in navigator)) return;
  let registration;
  try {
    registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  } catch {
    return; // the app still works, but only with internet
  }

  const offer = () => {
    if (registration.waiting && navigator.serviceWorker.controller) button.hidden = false;
  };
  offer();
  registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', offer));

  let asked = false;
  button.addEventListener('click', () => {
    asked = true;
    registration.waiting?.postMessage('use new version');
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => asked && location.reload());

  // An app on the home screen can stay open for days, so look again on return.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
