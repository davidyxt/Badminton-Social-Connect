import photo1 from "../assets/images/game-placeholder-1.webp";
import photo2 from "../assets/images/game-placeholder-2.webp";
import photo3 from "../assets/images/game-placeholder-3.webp";
import photo4 from "../assets/images/game-placeholder-4.webp";
import photo5 from "../assets/images/game-placeholder-5.webp";

const photos = [photo1, photo2, photo3, photo4, photo5];

// Games and leagues have no photo yet. Each one gets one of five
// placeholder photos, always the same one for the same id, so a game looks
// the same on Find Games, Game Details and the dashboard.
export function photoFor(id) {
  const sum = [...String(id || "")].reduce((n, c) => n + c.charCodeAt(0), 0);
  return photos[sum % photos.length];
}
