import { Link } from 'react-router-dom'
import { supportEmail, termsVersion } from '../policy'

const effective = new Date(`${termsVersion}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

export default function Legal() {
  return (
    <div className="container page legal">
      <h1>Terms &amp; Privacy</h1>
      <p className="hint">Effective {effective}</p>

      <h2 id="terms">Terms of use</h2>
      <p>
        ZZU Thrift is a marketplace for Washington State University students to buy,
        sell, trade, and give away items to each other. By creating an account you
        agree to the following.
      </p>
      <ul>
        <li><strong>Eligibility.</strong> You must be at least 18, be a current WSU student, and control a valid WSU email address. Email verification confirms access to that mailbox. Enrollment, identity, age and trustworthiness are not independently verified. Each person may have one account. Keep your account secure and report unauthorized access.</li>
        <li><strong>Your listings.</strong> Only list items you own and may legally sell. Describe their condition accurately, use photos you have permission to share, and remove items that are unavailable or unsafe.</li>
        <li><strong>Transactions are between users.</strong> ZZU Thrift doesn't process payments, hold funds, or guarantee any item or trade. Inspect items in person before paying, meet in busy public places, and never send a deposit or pay before you see the item.</li>
        <li><strong>Conduct.</strong> No harassment, threats, stalking, discrimination, spam, scams, misrepresentation, or pretending to be someone else or the ZZU Thrift team. Ratings must reflect real transactions. We may remove content, restrict access or suspend accounts for violations or safety concerns. Contact support to appeal a moderation decision.</li>
        <li><strong>Changes.</strong> If these terms or the privacy policy change, we publish a new effective date and ask you to accept the new version the next time you sign in. If you don't agree, you can delete your account.</li>
        <li><strong>No warranty.</strong> The service is provided as-is. To the fullest extent permitted by law, ZZU Thrift isn't liable for disputes, losses, or damages arising from transactions between users.</li>
      </ul>

      <h2 id="items">Prohibited items and content</h2>
      <p>These rules apply to listings, wanted posts, offers, messages and uploaded images, including free items and trades.</p>
      <ul>
        <li>Firearms, ammunition, explosives, dangerous weapons and weapon components.</li>
        <li>Alcohol, tobacco, nicotine products, vapes, cannabis, controlled substances, drug paraphernalia, prescription medications and regulated medical products.</li>
        <li>Stolen or counterfeit goods, fake IDs, unauthorized access credentials, financial accounts or personal information.</li>
        <li>Recalled, banned or dangerously defective products, hazardous materials and unsafe food. Check the <a href="https://www.cpsc.gov/Recalls" target="_blank" rel="noreferrer">CPSC recall database</a> before listing an item.</li>
        <li>Pirated copies, unauthorized digital materials, completed assignments, exam answers and services that facilitate academic dishonesty.</li>
        <li>Sexual services, exploitation, intimate content shared without consent, live animals, and anything prohibited by law or applicable WSU policy.</li>
      </ul>
      <p>Use the in-app report option or email support if you find prohibited content. Automated text checks may flag some content, and the operating team reviews reports.</p>

      <h2 id="privacy">Privacy</h2>
      <h3>What we collect and why</h3>
      <ul>
        <li><strong>Your account.</strong> Your WSU email, display name, and the date you accepted these terms and confirmed your age. We use them to sign you in, check eligibility and keep a record of what you agreed to.</li>
        <li><strong>Your optional profile.</strong> Your photo, bio, major and school year help other students know who they are meeting. You can leave them blank.</li>
        <li><strong>What you post and send.</strong> Listings, photos, wanted posts, messages, offers, ratings, reports and blocks run the marketplace and help keep it safe. We remove location and camera details from uploaded photos.</li>
        <li><strong>What you save.</strong> Favorites, saved searches, notifications and alert settings.</li>
        <li><strong>Usage records.</strong> Page visits, listing views, sign-ins, completed exchanges and searches that found nothing, linked to your account when you are signed in. We use them to find problems and improve the marketplace.</li>
        <li><strong>Security records.</strong> Sign-in sessions, scrambled counters that limit repeated attempts, and technical logs. Our hosting providers may log IP addresses.</li>
      </ul>
      <p>We don't collect passwords, payment details or precise location. We don't sell personal data, show third-party ads or add third-party trackers. The optional campus map has its own usage tracking, described below. ZZU Thrift has no AI features, and we don't use your content to train AI models.</p>

      <h3>Cookies and storage on your device</h3>
      <p>One essential cookie keeps you signed in for up to 30 days after your last visit. If you turn off “Keep me signed in”, the cookie is meant to go when you close your browser. A second security cookie remembers that this browser has used your account, for up to 180 days after your last visit, so we can tell you when a new device signs in. It can’t sign anyone in. Your browser also stores your color theme, search filters, recently viewed listings and unfinished listing drafts. We use no advertising or analytics cookies.</p>

      <h3>Who can see it</h3>
      <ul>
        <li><strong>Other people.</strong> Your first name, listings, ratings and completed-sale count are public. Only signed-in members see your full display name. You choose whether they also see your photo, bio, major and school year. Other users don't see your email. Anyone with a photo's link can open it.</li>
        <li><strong>ZZU Thrift operators.</strong> The people who run ZZU Thrift can see your name, WSU email, join date, account status, listings and wanted posts. They use this to run the site, review reports, and remove content or suspend accounts that break the rules.</li>
        <li><strong>Messages and offers.</strong> The two people involved can read them. Authorized operators may review them when needed for safety, support or legal obligations. They are not end-to-end encrypted.</li>
        <li><strong>Service providers.</strong> Our hosting, database, image storage and email providers process information to run the service.</li>
        <li><strong>Error reports.</strong> When something breaks, our server sends a technical report to Sentry, an error monitoring service, so we can fix it. It says what kind of error it was, which kind of page it was on and which lines of our code failed. We leave out your name, email, IP address, messages and photos. Your browser never contacts Sentry.</li>
        <li><strong>The campus map.</strong> The map loads only if you open it. It comes from Esri, which provides WSU's map service. Esri then receives your IP address and data about how you use the map, and may store data in your browser. We don't send Esri your name, email or messages.</li>
        <li><strong>Legal and safety needs.</strong> We may disclose information when the law requires it or to address safety, fraud or security incidents.</li>
      </ul>

      <h3>How long we keep it</h3>
      <ul>
        <li>Deleted listings can be restored for 7 days. After that we erase their photos. We keep the listing's text for related conversations and ratings until you delete your account.</li>
        <li>Messages are deleted after 1 year. Safety reports are deleted after 1 year once they are resolved. We keep an open report, and any message it is about, until the review ends.</li>
        <li>Usage records are deleted after 90 days.</li>
        <li>Sign-in sessions end 30 days after your last visit, or 12 hours after it if you turned off “Keep me signed in”. Either way, you sign in again at least every 180 days. Expired ones are deleted. Attempt counters are deleted after 14 days without use.</li>
        <li>Sign-ups that never confirm their email are deleted after 7 days.</li>
        <li>Other account data stays until you delete it or your account. Backup copies can remain for a limited time.</li>
      </ul>

      <h3>Your choices</h3>
      <ul>
        <li><strong>Get a copy.</strong> Choose <strong>Download my data</strong> in <Link to="/settings">Settings</Link>.</li>
        <li><strong>Correct it.</strong> Edit your profile and listings at any time. Email support about anything you can't change yourself.</li>
        <li><strong>Delete your account.</strong> Choose <strong>Delete my account</strong> in Settings. We remove your email, profile, listings, photos, wanted posts, saved items and usage records. Messages you sent, offers, and ratings you gave or received stay as part of other people's records under the name “Deleted account”. We also keep moderation records and the terms you accepted. Messages and reports are still deleted after the periods above. If a safety report is open, an operator reviews the request first.</li>
        <li><strong>Can't sign in?</strong> Email support from your account address. We aim to respond within 30 days and may ask you to prove you control the account. Never send us a sign-in code.</li>
      </ul>
      <p>ZZU Thrift is only for people aged 18 or older. If you believe someone younger has an account, tell us and we will review and remove it.</p>
      <p>The hosted service uses HTTPS and access controls. No service is completely secure. We investigate suspected incidents and notify people when the law requires it.</p>

      <h2 id="copyright">Copyright and takedown requests</h2>
      <p>Respect other people's intellectual property. We review copyright complaints, act promptly on valid notices, notify affected users, and may terminate accounts of repeat infringers in appropriate circumstances.</p>
      <p>Send copyright complaints to <a href={`mailto:${supportEmail}?subject=ZZU%20Thrift%20copyright%20notice`}>{supportEmail}</a>. Include your signature, the copyrighted work, the material and its location, contact information, a good-faith statement that the use is unauthorized, and a statement under penalty of perjury that the notice is accurate and you are authorized to act.</p>
      <p>If your content was removed in error, you can send a counter-notice with your signature, identification and former location of the content, a statement under penalty of perjury that removal resulted from mistake or misidentification, your name, address and phone, and consent to the applicable federal court jurisdiction and acceptance of service of process from the complainant or their agent. We will process qualifying counter-notices under 17 U.S.C. § 512. See the <a href="https://www.copyright.gov/512/" target="_blank" rel="noreferrer">U.S. Copyright Office notice and counter-notice resources</a>.</p>

      <h2 id="contact">Contact</h2>
      <p>
        For legal notices, safety concerns, support, privacy questions or account deletion, email <a href={`mailto:${supportEmail}?subject=ZZU%20Thrift%20question`}>{supportEmail}</a>.
      </p>
      <p className="hint">
        ZZU Thrift is a student-run project and is not an official Washington State
        University service. Use of university marks requires separate authorization.
      </p>
    </div>
  )
}
