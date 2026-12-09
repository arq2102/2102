import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "vite-react-shadcn-demo",
		compatibilityDate: "2026-12-01",
		entrypoint: "worker/index.ts",
		observability: {
			enabled: true,
		},
		assets: {
			notFoundHandling: "single-page-application",
		},
	},
});
