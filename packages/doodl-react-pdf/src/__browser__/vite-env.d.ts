// Vite's `?url` imports (the fixture PDF and the pdf.js worker) for the browser tests.
declare module "*?url" {
  const url: string;
  export default url;
}
