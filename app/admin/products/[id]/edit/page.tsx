import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase';
import Link from 'next/link';
import { Edit, ArrowLeft, LayoutDashboard } from 'lucide-react';
import ProductForm from '@/components/admin/ProductForm';
import DangerZone from './DangerZone';
import type { Product, Sport } from '@/lib/types';
import { toProduct } from '@/lib/types';

async function getProduct(id: string): Promise<Product | null> {
  const { data } = await supabaseAdmin.from('products').select('*').eq('id', id).maybeSingle();
  return data ? toProduct(data) : null;
}

async function getSports(): Promise<Sport[]> {
  const { data } = await supabaseAdmin.from('sports').select('*').order('name');
  return data ?? [];
}

// Lightweight list for the "prior-cycle product" picker (pre-release baseline).
async function getProductOptions(): Promise<{ id: string; name: string; year: string | null }[]> {
  const { data } = await supabaseAdmin
    .from('products')
    .select('id, name, year')
    .order('year', { ascending: false })
    .order('name');
  return data ?? [];
}

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [product, sports, productOptions] = await Promise.all([getProduct(id), getSports(), getProductOptions()]);

  if (!product) notFound();

  return (
    <div className="max-w-4xl mx-auto space-y-6">

      {/* Header — back arrow on the left jumps to the full products list;
          the right-side button opens the product dashboard (readiness +
          pipeline actions + chase cards). Edit and Dashboard are sibling
          views; the back arrow steps up a level. */}
      <div className="flex items-center gap-4">
        <Link
          href="/admin/products"
          className="flex items-center justify-center w-9 h-9 rounded-lg transition-colors hover:bg-[var(--terminal-surface-hover)]"
          style={{ border: '1px solid var(--terminal-border)', color: 'var(--text-secondary)' }}
          aria-label="Back to products list"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: 'var(--gradient-blue)' }}
          >
            <Edit className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
              Edit Product
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {product.name}
            </p>
          </div>
        </div>
        <Link
          href={`/admin/products/${id}`}
          className="ml-auto flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors hover:bg-[var(--terminal-surface-hover)]"
          style={{ border: '1px solid var(--terminal-border)', color: 'var(--text-secondary)' }}
        >
          <LayoutDashboard className="w-4 h-4" />
          <span>Product Dashboard →</span>
        </Link>
      </div>

      {/* Form */}
      <div
        className="rounded-xl overflow-hidden"
        style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}
      >
        <div className="h-1" style={{ background: 'var(--gradient-blue)' }} />
        <div className="p-6">
          <ProductForm sports={sports} product={product} productOptions={productOptions.filter(p => p.id !== id)} />
        </div>
      </div>

      {/* Danger zone — permanent product deletion. Visually isolated
          + type-to-confirm so admin can't fat-finger it. Hard-blocked
          when consumer breaks reference this product. */}
      <DangerZone productId={id} productName={product.name} />
    </div>
  );
}
