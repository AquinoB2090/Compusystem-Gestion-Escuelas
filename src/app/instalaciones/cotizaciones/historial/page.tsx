import { requireInstallationRole } from '../../access';
import QuoteHistory from './quote-history';

export default async function QuoteHistoryPage() {
  await requireInstallationRole();
  return <QuoteHistory />;
}
