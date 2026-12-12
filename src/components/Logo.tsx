import Link from 'next/link';
import { brand } from '@/config/brand';

export function Logo({
  light = false,
  href = '/',
}: {
  light?: boolean;
  href?: string;
}) {
  return (
    <Link className={`logo ${light ? 'logo-light' : ''}`} href={href}>
      <span className="logo-mark"><span>✳</span></span>
      <span>{brand.name.toLowerCase()}<i>.</i></span>
    </Link>
  );
}
