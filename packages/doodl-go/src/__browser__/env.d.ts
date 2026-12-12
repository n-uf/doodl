// Vite's `?url` suffix, as the browser checks import the pdf.js worker.
declare module "*?url" {
  const url: string;
  export default url;
}
