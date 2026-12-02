import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ModuleArticle } from '../_components/ModuleArticle';
import { GUIDE_MODULES, guideModule } from '../_content/registry';

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams(): { slug: string }[] {
  return GUIDE_MODULES.map((m) => ({ slug: m.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const mod = guideModule(slug);
  if (!mod) return { title: 'User Guide · FleetOps' };
  return { title: `${mod.title} · User Guide · FleetOps`, description: mod.purpose };
}

export default async function ModulePage({ params }: Props) {
  const { slug } = await params;
  const mod = guideModule(slug);
  if (!mod) notFound();
  return (
    <div className="ug-page">
      <ModuleArticle module={mod} />
    </div>
  );
}
