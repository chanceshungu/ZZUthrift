const supportEmail = 'chance.shungu@wsu.edu'

export default function Legal() {
  return (
    <div className="container page legal">
      <h1>Terms &amp; Privacy</h1>
      <p className="hint">Effective December 22, 2026</p>

      <h2 id="terms">Terms of use</h2>
      <p>
        ZZU Thrift is a marketplace for Washington State University students to buy,
        sell, trade, and give away items to each other. By creating an account you
        agree to the following.
      </p>
      <ul>
        <li><strong>Eligibility.</strong> You must be at least 18, be a current WSU student, and control a valid WSU email address. Email verification confirms access to that mailbox. Enrollment, identity, age and trustworthiness are not independently verified. Keep your account secure and report unauthorized access.</li>
        <li><strong>Your listings.</strong> Only list items you own and may legally sell. Describe their condition accurately, use photos you have permission to share, and remove items that are unavailable or unsafe.</li>
        <li><strong>Transactions are between users.</strong> ZZU Thrift doesn't process payments, hold funds, or guarantee any item or trade. Inspect items in person before paying, meet in busy public places, and avoid advance payments.</li>
        <li><strong>Conduct.</strong> No harassment, threats, stalking, discrimination, spam, scams, impersonation or misrepresentation. Ratings must reflect real transactions. We may remove content, restrict access or suspend accounts for violations or safety concerns. Contact support to appeal a moderation decision.</li>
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
      <p>We collect the minimum needed to run a campus marketplace:</p>
      <ul>
        <li><strong>What we store.</strong> Your WSU email, display name, optional profile details, listings and photos, messages, favorites, ratings, offers, reports, blocks, saved searches, security sessions, terms version and acceptance time, age confirmation time, and limited product-usage events.</li>
        <li><strong>What we don't.</strong> No passwords, payment information, precise location tracking, third-party advertising trackers, or sale of personal data.</li>
        <li><strong>Who sees what.</strong> You choose whether your photo, bio, major, and school year are public, visible to signed-in WSU email holders, or hidden. Your email is not shown to other users. Messages are accessible to conversation participants and may be reviewed by authorized operators when necessary for safety, support or legal obligations. Public listing photos can be accessed using their image URLs.</li>
        <li><strong>Service providers.</strong> Hosting, database, image storage and email providers process information needed to operate the service. Information may be disclosed when legally required or necessary to address safety, fraud or security incidents.</li>
        <li><strong>Deletion and retention.</strong> Email support from your account email to request deletion. We aim to respond within 30 days and may ask you to verify control of the account. We remove or de-identify account information and public listings, subject to necessary safety, legal and transaction records, other users' conversation history and limited backup retention. Security and usage records are periodically reviewed and expired records deleted.</li>
        <li><strong>Security.</strong> The hosted service uses HTTPS and access controls. We investigate suspected security incidents and provide notices when legally required.</li>
      </ul>

      <h2 id="copyright">Copyright and takedown requests</h2>
      <p>Respect other people's intellectual property. We review copyright complaints, act promptly on valid notices, notify affected users, and may terminate accounts of repeat infringers in appropriate circumstances.</p>
      <p>Send copyright complaints to <a href={`mailto:${supportEmail}?subject=ZZU%20Thrift%20copyright%20notice`}>{supportEmail}</a>. Include your signature, the copyrighted work, the material and its location, contact information, a good-faith statement that the use is unauthorized, and a statement under penalty of perjury that the notice is accurate and you are authorized to act.</p>
      <p>If your content was removed in error, you can send a counter-notice with your signature, identification and former location of the content, a statement under penalty of perjury that removal resulted from mistake or misidentification, your name, address and phone, and consent to the applicable federal court jurisdiction and acceptance of service of process from the complainant or their agent. We will process qualifying counter-notices under 17 U.S.C. § 512. See the <a href="https://www.copyright.gov/512/" target="_blank" rel="noreferrer">U.S. Copyright Office notice and counter-notice resources</a>.</p>

      <h2 id="contact">Contact</h2>
      <p>
        For legal notices, safety concerns, support, privacy questions or account deletion, email <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
      </p>
      <p className="hint">
        ZZU Thrift is a student-run project and is not an official Washington State
        University service. Use of university marks requires separate authorization.
      </p>
    </div>
  )
}
