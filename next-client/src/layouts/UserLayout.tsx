import Header from '@/components/user/Header';
import Footer from '@/components/user/Footer';
import FloatingActions from '@/components/user/FloatingActions';
import CartDrawer from '@/components/user/CartDrawer';
import { cn } from '@/lib/utils';

interface UserLayoutProps {
    children: React.ReactNode;
    className?: string;
    hideFooter?: boolean;
}

// Server Component – Header/Footer are "use client", but this wrapper can stay server
export default function UserLayout({ children, className, hideFooter = false }: UserLayoutProps) {
    return (
        // One navy background for every page (design "Mẫu 1", 11/12). The old bg-gradient-dark grew bright blue towards
        // the bottom and showed through wherever a page left its background open.
        <div className={cn('min-h-screen bg-cs-navy w-full max-w-full overflow-x-clip', className)}>
            <Header />
            <main className="relative">{children}</main>
            <FloatingActions />
            <CartDrawer />
            {!hideFooter && <Footer />}
        </div>
    );
}
