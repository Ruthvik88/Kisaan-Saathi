/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#2d5a27",
        accent: "#ffb81c",
        background: "#fbf9f5",
        surface: {
          DEFAULT: "#f5f3ef",
          dark: "#efede9",
        },
        text: "#1a1c19",
      },
      fontFamily: {
        // See index.css: Latin first, then each Indian script's Noto Sans.
        display: ['"Plus Jakarta Sans Variable"', '"Noto Sans Telugu Variable"', '"Noto Sans Devanagari Variable"', '"Noto Sans Kannada Variable"', '"Noto Sans Tamil Variable"', "system-ui", "sans-serif"],
        body: ['"Plus Jakarta Sans Variable"', '"Noto Sans Telugu Variable"', '"Noto Sans Devanagari Variable"', '"Noto Sans Kannada Variable"', '"Noto Sans Tamil Variable"', "system-ui", "sans-serif"],
      },
      screens: {
        // Short phones (360x640 class): smaller mic.
        short: { raw: "(max-height: 720px)" },
      },
    },
  },
  plugins: [],
};
