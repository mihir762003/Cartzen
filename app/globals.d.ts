declare module "*.css";
declare module "*.css?inline" {
  const css: string;
  export default css;
}

interface Window {
  shopify?: {
    scopes?: {
      query?: () => Promise<{ granted: string[]; required: string[]; optional: string[] }>;
      request?: (scopes: string[]) => Promise<{
        result: "granted-all" | "declined-all";
        detail: { granted: string[]; required: string[]; optional: string[] };
      }>;
    };
  };
}
