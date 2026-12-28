// Where the phone is. Works without internet, but not always inside a building.

/** True if the owner said yes before, so asking now shows no question. */
export async function locationAllowed() {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch {
    return false;
  }
}

const TROUBLE = {
  1: 'The app may not see your location. You can allow it in the settings of Chrome.',
  2: 'Your phone cannot find its location now.',
  3: 'Finding your location took too long. Try again outside.',
};

/** Position as { lat, lon }. Asks the owner for permission the first time. */
export function whereAmI() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(TROUBLE[2]));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
      (e) => reject(new Error(TROUBLE[e.code] ?? TROUBLE[2])),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5 * 60000 },
    );
  });
}
