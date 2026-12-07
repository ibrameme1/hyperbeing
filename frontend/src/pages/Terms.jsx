import PublicPage from '../components/PublicPage';
import { useSeo } from '../seo';

const LAST_UPDATED = 'December 7, 2026';

export default function Terms() {
  useSeo('/terms');
  return (
    <PublicPage eyebrow="Legal" title="Terms of Service" meta={`Last updated: ${LAST_UPDATED}`}>
      <div className="pub-legal">

          {/* Sections render in number order (7 has a list, so it is markup). */}
          {[
            ['1. Acceptance of Terms', 'By accessing or using HyperBeing ("Service"), you agree to be bound by these Terms of Service. If you do not agree, do not use the Service.'],
            ['2. Eligibility', 'You must be at least 18 years of age to create an account and use HyperBeing. By using the Service, you represent that you meet this requirement. We do not knowingly permit persons under 18 to use the Service, and we will terminate any account we discover belongs to a minor.'],
            ['3. Description of Service', 'HyperBeing is an AI-powered presentation generation platform. You provide a brief, and our AI generates presentation slides, images, and supporting content. Features and availability may change at any time.'],
            ['4. Accounts and Security', 'You are responsible for maintaining the confidentiality of your account credentials. You agree to notify us immediately of any unauthorized use. We are not liable for losses from unauthorized access resulting from your failure to safeguard your credentials.'],
            ['5. Subscriptions and Payments', 'Paid plans are billed on a recurring monthly or annual basis via Stripe and renew automatically until you cancel. Credits are allocated at the start of each billing period and do not roll over. You can cancel at any time through the billing portal; your access continues until the end of the current period. All payments are non-refundable except as required by law.'],
            ['5a. Introductory Prices and Renewals', 'Some plans are offered at an introductory price for the first billing period only. On annual billing, the discounted annual price covers your first year; the subscription then renews each year at the full annual price shown at checkout (for example, Pro renews at $780 per year, the equivalent of $65 per month). On monthly business plans, the first month is charged at the introductory per-seat price and later months at the full per-seat price. Business annual plans renew at $60 per seat per month (Team) or $120 per seat per month (Scale), billed yearly. The exact first-period and renewal amounts are shown on the checkout page before you pay and in your confirmation email. Introductory prices apply once per account.'],
            ['5b. Business Plans and Seats', 'Team and Scale plans are billed per seat. Each seat is for one named person and includes its own monthly credits, which cannot be pooled or transferred between seats. The account owner can invite and remove members and change the number of seats. Added seats are charged immediately, prorated for the rest of the billing period; removed seats take effect from the next bill, without a refund for the current period. If a payment fails and cannot be collected, all seats may be paused until it is paid. Joining a team or starting one ends any personal paid plan on that account, and the unused part of the personal plan is credited to your account balance.'],
            ['6. Credits', 'Credits are consumed when you generate presentations, add slides, or regenerate slides. Credits expire at the end of each billing period and cannot be transferred. Free credits granted upon signup are also subject to expiry.'],
          ].map(([title, body]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{body}</p>
            </section>
          ))}
          <section>
            <h2>7. Acceptable Use</h2>
            <p>You agree not to use HyperBeing to:</p>
            <ul>
              <li>Generate content that is illegal, harmful, threatening, or defamatory</li>
              <li>Infringe the intellectual property rights of others</li>
              <li>Attempt to reverse engineer or scrape the Service</li>
              <li>Use the Service for any purpose that violates applicable law</li>
            </ul>
          </section>
          {[
            ['8. Intellectual Property', 'You own the presentations you create. By using the Service, you grant HyperBeing a limited licence to process your inputs solely to provide the Service. HyperBeing retains all rights to its platform, models, and proprietary technology.'],
            ['9. Disclaimer of Warranties', 'The Service is provided "as is" without warranties of any kind. We do not guarantee that AI-generated content will be accurate, complete, or fit for any particular purpose. You are responsible for reviewing and verifying all generated content before use.'],
            ['10. Limitation of Liability', "To the maximum extent permitted by law, HyperBeing's total liability for any claim arising from use of the Service is limited to the amount you paid us in the three months preceding the claim. We are not liable for indirect, incidental, or consequential damages."],
            ['11. Changes to Terms', 'We may update these Terms at any time. Continued use of the Service after changes constitutes acceptance of the revised Terms. We will notify you of material changes via email or a notice within the platform.'],
          ].map(([title, body]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{body}</p>
            </section>
          ))}


          <section>
            <h2>12. Contact</h2>
            <p>For questions about these Terms, contact us at <a href="mailto:team@hyperbeing.co">team@hyperbeing.co</a>.</p>
          </section>
      </div>
    </PublicPage>
  );
}
