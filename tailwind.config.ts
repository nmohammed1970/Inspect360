import type { Config } from "tailwindcss";

/**
 * Tailwind's stock colours, retuned to the product palette so any page using e.g. `bg-amber-100`
 * matches the status tags in statusPriorityStyles.ts and portal-page.css.
 */
const green = { 50: "#F0FAF4", 100: "#E6F6EC", 200: "#BFE5CD", 300: "#8FD0A8", 400: "#5FBB82", 500: "#3FA968", 600: "#258049", 700: "#1F6B3A", 800: "#1F6B3A", 900: "#18532D", 950: "#0E3A1E" };
const amber = { 50: "#FFF7E8", 100: "#FFEBC7", 200: "#FBD99A", 300: "#F8C670", 400: "#F5B13D", 500: "#EB9F1F", 600: "#A86000", 700: "#8F5200", 800: "#8F5200", 900: "#6F4000", 950: "#4A2A00" };
const red = { 50: "#FEF2F3", 100: "#FCDDDF", 200: "#F6BDC0", 300: "#F1969A", 400: "#EC6A6F", 500: "#DC3A41", 600: "#C4262C", 700: "#B91C22", 800: "#B91C22", 900: "#8F151A", 950: "#5C0D11" };
const navy = { 50: "#EEF3F9", 100: "#DCE5F0", 200: "#BDCDE0", 300: "#93ACCB", 400: "#5F82B3", 500: "#45699C", 600: "#2B5587", 700: "#0F4472", 800: "#013765", 900: "#013765", 950: "#01223F" };
const teal = { 50: "#E9F9F8", 100: "#CFF4F1", 200: "#9DE6E1", 300: "#5FD8D1", 400: "#2FCBC3", 500: "#04C6BD", 600: "#038F89", 700: "#027A74", 800: "#02635E", 900: "#024F4B", 950: "#013330" };
const slate = { 50: "#F4F7FA", 100: "#EAEFF4", 200: "#E1E8EF", 300: "#C9D4E0", 400: "#8496AC", 500: "#5E718A", 600: "#4B5D75", 700: "#3E5372", 800: "#1D3F63", 900: "#013765", 950: "#012B50" };
const violet = { 50: "#F4F3FE", 100: "#E5E2FC", 200: "#CBC5F7", 300: "#B0A8EF", 400: "#978FE6", 500: "#7A70D8", 600: "#5A4FC0", 700: "#433AA8", 800: "#433AA8", 900: "#332C82", 950: "#211C57" };

export default {
  darkMode: ["class"],
  content: [
    "./client/index.html",
    "./client/src/**/*.{js,jsx,ts,tsx}",
    "./shared/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      borderRadius: {
        lg: ".5625rem", /* 9px */
        md: ".375rem", /* 6px */
        sm: ".1875rem", /* 3px */
        button: "var(--radius-button)", /* 8px workspace */
        card: "var(--radius-card)", /* 8px workspace */
        input: "var(--radius-input)", /* 8px */
      },
      boxShadow: {
        card: "var(--shadow-card)",
        "card-hover": "var(--shadow-card-hover)",
        dialog: "var(--shadow-dialog)",
        "brand-cta": "var(--shadow-brand-cta)",
        "brand-cta-hover": "var(--shadow-brand-cta-hover)",
        "brand-cta-active": "var(--shadow-brand-cta-active)",
      },
      colors: {
        green, emerald: green, amber, yellow: amber, red, rose: red, sky: navy, blue: navy, teal, cyan: teal,
        slate, gray: slate, zinc: slate, neutral: slate, violet, purple: violet, indigo: violet,
        // Flat / base colors (regular buttons)
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
          border: "hsl(var(--card-border) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
          border: "hsl(var(--popover-border) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
          border: "var(--primary-border)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
          border: "var(--secondary-border)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
          border: "var(--muted-border)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
          border: "var(--accent-border)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
          border: "var(--destructive-border)",
        },
        ring: "hsl(var(--ring) / <alpha-value>)",
        chart: {
          "1": "hsl(var(--chart-1) / <alpha-value>)",
          "2": "hsl(var(--chart-2) / <alpha-value>)",
          "3": "hsl(var(--chart-3) / <alpha-value>)",
          "4": "hsl(var(--chart-4) / <alpha-value>)",
          "5": "hsl(var(--chart-5) / <alpha-value>)",
        },
        sidebar: {
          ring: "hsl(var(--sidebar-ring) / <alpha-value>)",
          DEFAULT: "hsl(var(--sidebar) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-foreground) / <alpha-value>)",
          border: "hsl(var(--sidebar-border) / <alpha-value>)",
        },
        "sidebar-primary": {
          DEFAULT: "hsl(var(--sidebar-primary) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-primary-foreground) / <alpha-value>)",
          border: "var(--sidebar-primary-border)",
        },
        "sidebar-accent": {
          DEFAULT: "hsl(var(--sidebar-accent) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-accent-foreground) / <alpha-value>)",
          border: "var(--sidebar-accent-border)"
        },
        status: {
          online: "hsl(var(--success) / <alpha-value>)",
          away: "hsl(var(--warning) / <alpha-value>)",
          busy: "hsl(var(--destructive) / <alpha-value>)",
          offline: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
        success: {
          DEFAULT: "hsl(var(--success) / <alpha-value>)",
          foreground: "hsl(var(--success-foreground) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "hsl(var(--warning) / <alpha-value>)",
          foreground: "hsl(var(--warning-foreground) / <alpha-value>)",
        },
        info: {
          DEFAULT: "hsl(var(--info) / <alpha-value>)",
          foreground: "hsl(var(--info-foreground) / <alpha-value>)",
        },
        navy: "hsl(207 98% 20% / <alpha-value>)",
        mist: "hsl(190 27% 96% / <alpha-value>)",
        slate: "hsl(206 27% 35% / <alpha-value>)",
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        heading: ["var(--font-heading)"],
        serif: ["var(--font-serif)"],
        mono: ["var(--font-mono)"],
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "pdf-indeterminate": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(350%)" },
        },
        "pdf-indeterminate-pulse": {
          "0%, 100%": { opacity: "0.4" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "pdf-indeterminate": "pdf-indeterminate 1.4s ease-in-out infinite",
        "pdf-indeterminate-pulse": "pdf-indeterminate-pulse 1.4s ease-in-out infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
