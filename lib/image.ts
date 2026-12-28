/** 長い辺を1600pxまで縮めてJPEGにする。スマホの写真でも保存容量を使いすぎない */
export const shrink = async (file: Blob): Promise<Blob> => {
  const img = await createImageBitmap(file).catch(() => { throw new Error("画像として読めないファイルです"); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * k);
  canvas.height = Math.round(img.height * k);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, ng) => canvas.toBlob((b) => (b ? ok(b) : ng(new Error("画像を変換できませんでした"))), "image/jpeg", 0.85));
};
