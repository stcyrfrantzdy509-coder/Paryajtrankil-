import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
 title:"PARYAJTRANKIL — Le football, à ta façon",
 description:"Plateforme de démonstration de paris sportifs football. Jeux et portefeuille virtuels en gourdes haïtiennes.",
 applicationName:"PARYAJTRANKIL"
};
export const viewport: Viewport = { width:"device-width", initialScale:1, themeColor:"#081426" };
export default function RootLayout({children}:{children:React.ReactNode}) {
 return <html lang="fr"><body>{children}</body></html>;
}
