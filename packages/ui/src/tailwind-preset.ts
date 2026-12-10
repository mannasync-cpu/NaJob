import { BVODAC_PALETTE, SEMANTIC_COLORS, TYPOGRAPHY } from "@xjobs/config";

export const bvodacTailwindPreset = {
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: BVODAC_PALETTE.navy,
          hover: SEMANTIC_COLORS.primaryHover,
          tint: SEMANTIC_COLORS.successBg,
        },
        crimson: {
          DEFAULT: BVODAC_PALETTE.crimson,
          hover: SEMANTIC_COLORS.accentHover,
          tint: SEMANTIC_COLORS.dangerBg,
        },
        white: BVODAC_PALETTE.white,
        surface: {
          muted: BVODAC_PALETTE.surfaceMuted,
        },
        slate: BVODAC_PALETTE.slate,
        ink: BVODAC_PALETTE.ink,
        border: SEMANTIC_COLORS.border,
        royal: {
          DEFAULT: SEMANTIC_COLORS.infoText,
          tint: SEMANTIC_COLORS.infoBg,
        },
        amber: {
          DEFAULT: SEMANTIC_COLORS.warningText,
          tint: SEMANTIC_COLORS.warningBg,
        },
      },
      fontFamily: {
        heading: [TYPOGRAPHY.headingFont, "ui-sans-serif", "system-ui", "sans-serif"],
        sans: [TYPOGRAPHY.bodyFont, "ui-sans-serif", "system-ui", "sans-serif"],
      },
    },
  },
} as const;

export default bvodacTailwindPreset;
