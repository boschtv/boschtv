/**
 * The Mac's install window, in points: package.mjs puts the icons here and make-dmg-background.mjs draws around
 * them. Run make-dmg-background.mjs again after a change. x and y are the middle of an icon.
 */
export const DMG = {
  width: 720,
  height: 500,
  iconSize: 112,
  textSize: 13,
  app: { x: 190, y: 268 },
  applications: { x: 530, y: 268 },
}
