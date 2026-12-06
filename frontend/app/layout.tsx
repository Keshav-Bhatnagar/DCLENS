import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/context/ThemeContext";

export const metadata: Metadata = {
  title: "DecisionLens — AI Decision Intelligence Platform",
  description:
    "Transform messy thoughts, meeting audio, and documents into evidence-backed decisions and actionable roadmaps.",
  openGraph: {
    title: "DecisionLens — AI Decision Intelligence Platform",
    description:
      "Transform messy thoughts, meeting audio, and documents into evidence-backed decisions and actionable roadmaps.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('decisionlens_theme');if(t==='dark'){document.documentElement.classList.add('dark')}else{document.documentElement.classList.remove('dark')}}catch(e){}})()`,
          }}
        />
      </head>
      <body className="antialiased bg-[#F2ECE0] text-[#242019] dark:bg-[#181614] dark:text-[#F0EAE1] min-h-screen transition-colors duration-200">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
