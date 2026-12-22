"use client";

// Lien de navigation avec retour de pression Motion (scale 0,97, DESIGN.md § 7). Navigation instantanée.
// Si la section de CSP de la cible diffère de celle du chemin courant (`usePathname()` brut), le lien est un
// `<a>` simple : une navigation côté client garderait la CSP du document d'origine (spec listes-navigation).
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cspSection } from "@/lib/csp-section";

const MotionLink = motion.create(Link);
const MotionAnchor = motion.a;

type NavLinkProps = {
  href: string;
  active: boolean;
  className: string;
  children: React.ReactNode;
};

export function NavLink({ href, active, className, children }: NavLinkProps) {
  const pathname = usePathname();
  const Component =
    cspSection(href) === cspSection(pathname) ? MotionLink : MotionAnchor;
  return (
    <Component
      href={href}
      aria-current={active ? "page" : undefined}
      whileTap={{ scale: 0.97 }}
      transition={{ duration: 0.1, ease: "easeOut" }}
      className={className}
    >
      {children}
    </Component>
  );
}
