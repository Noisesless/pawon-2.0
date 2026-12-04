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
    <div className="flex flex-col min-h-[100dvh] bg-gray-50 pb-[calc(5rem+env(safe-area-inset-bottom))]">
      <main className="flex-grow">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
