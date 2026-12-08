/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        cmd: {
          bg: "#060D1A",
          panel: "#0C1729",
          card: "#111F36",
          border: "#1E3252",
          cyan: "#06B6D4",
          teal: "#14B8A6",
        },
      },
    },
  },
  plugins: [],
};
