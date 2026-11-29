import "./globals.css";
import { THEME_BOOT } from "@/lib/theme";
import { Geist } from "next/font/google";
import Shell from "@/components/Shell";
import Translator from "@/components/Translator";
import { ChatProvider } from "@/lib/chat";
import { SyncProvider } from "@/components/SyncProvider";
const sans = Geist({ subsets: ["latin"], variable: "--sans" });
export const metadata = { title: "Onconnect: medical explanations that adapt to the reader", description: "Personalized pediatric oncology education with transparent adaptation" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en" data-theme="night" suppressHydrationWarning className={sans.variable}><head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head><body><a className="skip" href="#main">Skip to content</a><SyncProvider><ChatProvider><Translator /><Shell>{children}</Shell></ChatProvider></SyncProvider></body></html>);
}
