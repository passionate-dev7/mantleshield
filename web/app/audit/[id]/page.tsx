import { AuditDetail } from '../../../components/AuditDetail';
import Link from 'next/link';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function AuditPage({ params }: Props) {
  const { id } = await params;
  const auditId = BigInt(id);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm">
        <Link href="/explorer" className="text-gray-500 hover:text-gray-800">
          Explorer
        </Link>
        <span className="text-gray-300">/</span>
        <span className="text-gray-800 font-medium">Audit #{id}</span>
      </div>
      <AuditDetail auditId={auditId} />
    </div>
  );
}
