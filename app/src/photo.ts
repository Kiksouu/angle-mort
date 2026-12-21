// Réduit une photo et la réencode : la position de prise de vue et le modèle du téléphone n'y sont plus.
const COTE_MAX = 1280;

export async function reduire(fichier: Blob): Promise<Blob> {
  const image = await createImageBitmap(fichier, { imageOrientation: "from-image" });
  const echelle = Math.min(1, COTE_MAX / Math.max(image.width, image.height));
  const c = document.createElement("canvas");
  c.width = Math.round(image.width * echelle);
  c.height = Math.round(image.height * echelle);
  c.getContext("2d")!.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("image illisible"))), "image/jpeg", 0.8));
}
