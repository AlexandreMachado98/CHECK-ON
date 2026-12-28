import type { Metadata } from 'next';
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'CHECK-ON Plataforma',
  description: 'Sistema integrado operacional',
  // Prévia de links (WhatsApp, e-mail): nome, idioma e a imagem opengraph-image.png desta pasta.
  openGraph: { siteName: 'CHECK-ON', locale: 'pt_BR', type: 'website', description: 'Sistema integrado operacional' },
  // O painel já é em português. Se o Chrome traduzir a página, o tradutor troca os textos por
  // elementos dele e o React quebra ao atualizar a tela ("Application error").
  other: { google: 'notranslate' },
};

const THEME_SCRIPT = "try{if(location.pathname.indexOf('/dashboard')===0&&localStorage.getItem('theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" translate="no" className="notranslate" suppressHydrationWarning>
      <head>
        {/* Tema do painel antes de pintar a tela (sem piscar): claro por padrão (tema Centro de Operações); escuro só para quem escolheu. Impressões e páginas públicas ficam claras. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans">
        {children}
      </body>
    </html>
  );
}

