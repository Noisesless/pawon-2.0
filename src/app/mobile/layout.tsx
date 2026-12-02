import type { Metadata } from "next";
import BottomNav from "@/components/mobile/BottomNav";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: true,
  },
};

export default function MobileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50 pb-20">
      <main className="flex-grow">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
