/** Reads picked files as bare base64 (no data-URL prefix), skipping anything that fails. */
export async function filesToBase64(files: File[]): Promise<string[]> {
  const encoded = await Promise.all(
    files.map(
      (file) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = typeof reader.result === "string" ? reader.result : "";
            const comma = dataUrl.indexOf(",");
            resolve(comma >= 0 ? dataUrl.slice(comma + 1) : "");
          };
          reader.onerror = () => reject(new Error("file"));
          reader.readAsDataURL(file);
        }),
    ),
  );
  return encoded.filter((item) => item.length > 0);
}
