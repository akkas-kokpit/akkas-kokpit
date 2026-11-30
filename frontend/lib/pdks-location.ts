export async function getPdksActionLocation(): Promise<{ latitude: number; longitude: number } | undefined> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return undefined;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => resolve({ latitude, longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 },
    );
  });
}
