
import '@/brand/tokens.css';
import '@/components/ui/hx.css';
import './design.css';


export const metadata = { title: 'Design system · The Helios Hub' };

export default function DesignLayout({ children }: { children: React.ReactNode }) {
  return <div className="hx ds">{children}</div>;
}
