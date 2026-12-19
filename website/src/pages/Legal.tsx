import { PrivacyPolicy } from './PrivacyPolicy';
import { TermsOfService } from './TermsOfService';

export function Legal({ privacy }: { privacy: boolean }) {
  return privacy ? <PrivacyPolicy /> : <TermsOfService />;
}
