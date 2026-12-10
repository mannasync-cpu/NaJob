import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.bvodac.xjobs",
  appName: "NaJob HR",
  webDir: "dist",
  server: {
    cleartext: true,
  },
};

export default config;
