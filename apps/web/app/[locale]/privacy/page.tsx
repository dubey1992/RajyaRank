import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { LegalPageLayout } from '@/components/LegalPageLayout';

// Not static: see the same line in request-demo/page.tsx.
export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'गोपनीयता नीति' : 'Privacy Policy';
  const description = hi
    ? 'RajyaRank आपकी जानकारी कैसे एकत्र, उपयोग और सुरक्षित करता है।'
    : 'How RajyaRank collects, uses, and protects your information.';
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/privacy`,
      languages: { 'hi-IN': '/hi/privacy', 'en-IN': '/en/privacy', 'x-default': '/en/privacy' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/privacy`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function PrivacyPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';

  return (
    <LegalPageLayout locale={locale} titleHi="गोपनीयता नीति" titleEn="Privacy Policy" updatedOn="25 December 2026">
      {hi ? (
        <>
          <p>यह नीति बताती है कि RajyaRank आपकी जानकारी कैसे एकत्र, उपयोग और सुरक्षित करता है।</p>

          <h2>1. हम क्या एकत्र करते हैं</h2>
          <ul>
            <li>खाता जानकारी: नाम, मोबाइल नंबर, ईमेल, लक्ष्य परीक्षा।</li>
            <li>उपयोग डेटा: पाठ प्रगति, टेस्ट अंक, अध्ययन समय — ताकि हम आपकी अध्ययन योजना को व्यक्तिगत बना सकें।</li>
            <li>भुगतान मेटाडेटा: ऑर्डर व लेन-देन आईडी। हम आपके कार्ड/बैंक विवरण कभी संग्रहीत नहीं करते — वह सीधे Razorpay द्वारा संभाला जाता है।</li>
            <li>संचार: सपोर्ट टिकट, संपर्क फ़ॉर्म संदेश, और डाउट सबमिशन।</li>
          </ul>

          <h2>2. हम इसका उपयोग कैसे करते हैं</h2>
          <p>आपकी जानकारी का उपयोग सेवा प्रदान करने, आपकी प्रगति ट्रैक करने, भुगतान संसाधित करने, ज़रूरी सूचनाएँ (OTP, परीक्षा अलर्ट, भुगतान रसीद) भेजने और सहायता प्रदान करने के लिए किया जाता है। हम आपका डेटा किसी तीसरे पक्ष को विज्ञापन के लिए नहीं बेचते।</p>

          <h2>3. तृतीय-पक्ष सेवाएँ</h2>
          <p>हम भुगतान के लिए Razorpay, SMS/OTP के लिए SMS गेटवे, ईमेल के लिए SMTP प्रदाता, फ़ाइल भंडारण के लिए क्लाउड स्टोरेज, और RajyaRank AI ट्यूटर के लिए Anthropic (<a href="#ai-tutor" className="font-bold text-orange-700 underline">§9</a>) का उपयोग करते हैं। ये सेवाएँ केवल उतना डेटा प्राप्त करती हैं जितना उनके कार्य के लिए आवश्यक है।</p>

          <h2>4. कुकीज़ व सत्र</h2>
          <p>हम आपको साइन-इन रखने के लिए आवश्यक सत्र कुकीज़ का उपयोग करते हैं। हम तृतीय-पक्ष विज्ञापन-ट्रैकिंग कुकीज़ का उपयोग नहीं करते।</p>

          <h2>5. डेटा प्रतिधारण</h2>
          <p>हम आपका डेटा तब तक रखते हैं जब तक आपका खाता सक्रिय है, या कानूनी/लेखा आवश्यकताओं के लिए आवश्यक हो। आप खाता हटाने का अनुरोध कर सकते हैं।</p>

          <h2 id="account-deletion" className="scroll-mt-32">6. आपके अधिकार व खाता हटाना</h2>
          <p>आप अपनी जानकारी तक पहुँच, उसे सही करने, या हटाने का अनुरोध कर सकते हैं। खाता हटाने के लिए:</p>
          <ul>
            <li>वेब पर: अपने <strong>प्रोफ़ाइल व सेटिंग्स</strong> पेज पर जाएं → "डेंजर ज़ोन" सेक्शन → "मेरा खाता हटाएं"।</li>
            <li>मोबाइल ऐप पर: <strong>Account</strong> स्क्रीन पर जाएं → "Delete my account"।</li>
            <li>या हमारे <strong>संपर्क पृष्ठ</strong> के माध्यम से सीधे अनुरोध भेजें।</li>
          </ul>
          <p>अनुरोध मिलने के कुछ कार्य दिवसों में, हमारी टीम आपका नाम, ईमेल और फ़ोन नंबर स्थायी रूप से हटा देती है और आपको हर डिवाइस से लॉग आउट कर देती है। ऑर्डर व भुगतान रिकॉर्ड कानूनी/लेखा आवश्यकताओं के लिए बने रहते हैं (ऊपर देखें §5) — इनमें कोई भी जानकारी नहीं होती जो सीधे आपसे संपर्क करने के लिए उपयोग की जा सके।</p>

          <h2>7. नाबालिगों की गोपनीयता</h2>
          <p>18 वर्ष से कम आयु के उपयोगकर्ताओं का डेटा अभिभावक की सहमति से ही एकत्र किया जाता है।</p>

          <h2>8. सुरक्षा</h2>
          <p>हम आपके डेटा की सुरक्षा के लिए एन्क्रिप्शन, एक्सेस नियंत्रण और नियमित सुरक्षा समीक्षा का उपयोग करते हैं।</p>

          <h2 id="ai-tutor" className="scroll-mt-32">9. RajyaRank AI ट्यूटर, फ़ोटो और आवाज़</h2>
          <ul>
            <li><strong>जवाब कौन बनाता है:</strong> आपके सवाल और भेजी गई फ़ोटो Anthropic को जाती हैं, जिसका AI जवाब तैयार करता है। हम आपके खाते का फ़ोन नंबर, ईमेल या पासवर्ड उसे नहीं भेजते। आप जो लिखते हैं, वह वैसा ही जाता है, इसलिए निजी जानकारी न लिखें।</li>
            <li><strong>फ़ोटो में क्या हो:</strong> सिर्फ़ सवाल या पन्ने की फ़ोटो लें। चेहरा, नाम या फ़ोन नंबर फ़ोटो में हो, तो वह भी Anthropic तक पहुँचता है। फ़ोटो में छिपी जानकारी, जैसे जगह, हम पहले ही हटा देते हैं।</li>
            <li><strong>फ़ोटो कब तक रहती है:</strong> ट्यूटर की बातचीत में भेजी फ़ोटो हम 30 दिन बाद हटा देते हैं। आप उसे पहले भी, बातचीत में या "मेरी भेजी फ़ोटो" से, हटा सकते हैं। उसकी पुरानी प्रतियाँ इसके बाद कुछ दिनों में मिट जाती हैं। "मेरे विषय" में सिलेबस पढ़ने के लिए दी गई फ़ोटो हम सेव नहीं करते।</li>
            <li><strong>बैकअप:</strong> भेजी गई फ़ोटो की एक प्रति भारत से बाहर, सिंगापुर में, कुछ दिनों के लिए रहती है और फिर मिट जाती है।</li>
            <li><strong>उपयोग:</strong> हम इन फ़ोटो का उपयोग सिर्फ़ आपके सवाल का जवाब देने के लिए करते हैं, विज्ञापन के लिए कभी नहीं।</li>
            <li><strong>आवाज़:</strong> बोलकर पूछने पर आपका ब्राउज़र या फ़ोन आवाज़ को लिखता है, और इसके लिए उसे अपनी कंपनी, जैसे Google या Apple, को भेज सकता है। RajyaRank को आपकी आवाज़ नहीं मिलती, सिर्फ़ लिखे हुए शब्द मिलते हैं।</li>
          </ul>

          <h2>10. संपर्क</h2>
          <p>गोपनीयता संबंधी प्रश्नों के लिए, कृपया हमारे संपर्क पृष्ठ के माध्यम से लिखें।</p>
        </>
      ) : (
        <>
          <p>This policy explains how RajyaRank collects, uses, and protects your information.</p>

          <h2>1. What We Collect</h2>
          <ul>
            <li>Account information: name, mobile number, email, target exam.</li>
            <li>Usage data: lesson progress, test scores, study time — so we can personalise your study plan.</li>
            <li>Payment metadata: order and transaction IDs. We never store your card/bank details — that is handled directly by Razorpay.</li>
            <li>Communications: support tickets, contact form messages, and doubt submissions.</li>
          </ul>

          <h2>2. How We Use It</h2>
          <p>Your information is used to deliver the Service, track your progress, process payments, send essential notifications (OTP, exam alerts, payment receipts), and provide support. We do not sell your data to third parties for advertising.</p>

          <h2>3. Third-Party Services</h2>
          <p>We use Razorpay for payments, an SMS gateway for SMS/OTP, an SMTP provider for email, cloud storage for files, and Anthropic for RajyaRank AI Tutor (see <a href="#ai-tutor" className="font-bold text-orange-700 underline">§9</a>). These services only receive the data necessary for their function.</p>

          <h2>4. Cookies &amp; Sessions</h2>
          <p>We use essential session cookies to keep you signed in. We do not use third-party ad-tracking cookies.</p>

          <h2>5. Data Retention</h2>
          <p>We retain your data for as long as your account is active, or as required for legal/accounting purposes. You may request account deletion.</p>

          <h2 id="account-deletion" className="scroll-mt-32">6. Your Rights &amp; Account Deletion</h2>
          <p>You may request access to, correction of, or deletion of your information. To delete your account:</p>
          <ul>
            <li>On the web: go to your <strong>Profile &amp; Settings</strong> page → the &quot;Danger zone&quot; section → &quot;Delete my account&quot;.</li>
            <li>In the mobile app: go to the <strong>Account</strong> screen → &quot;Delete my account&quot;.</li>
            <li>Or send a request directly via our <strong>Contact page</strong>.</li>
          </ul>
          <p>Within a few business days of receiving the request, our team permanently removes your name, email, and phone number, and signs you out of every device. Order and payment records are kept for legal/accounting requirements (see §5 above) — none of that retained data can be used to contact you directly.</p>

          <h2>7. Children&apos;s Privacy</h2>
          <p>Data for users under 18 is collected only with a parent or guardian&apos;s consent.</p>

          <h2>8. Security</h2>
          <p>We use encryption, access controls, and regular security review to protect your data.</p>

          <h2 id="ai-tutor" className="scroll-mt-32">9. RajyaRank AI Tutor, Photos and Voice</h2>
          <ul>
            <li><strong>Who writes the answers:</strong> your questions, and any photos you send, go to Anthropic, whose AI prepares the answer. We don&apos;t send it the phone number, email or password on your account. What you type is sent as you wrote it, so please leave out personal details.</li>
            <li><strong>What to photograph:</strong> only the question or page. If a face, name or phone number is in the photo, it reaches Anthropic too. We first remove details hidden in the file, such as where it was taken.</li>
            <li><strong>How long we keep photos:</strong> we delete photos sent in a tutor chat after 30 days. You can delete one sooner, in the chat or under &quot;Photos I sent&quot;. Older copies of it are erased within a few days after that. We don&apos;t save photos you give My subjects to read a syllabus.</li>
            <li><strong>Backup:</strong> a copy of each photo sent in a chat is kept outside India, in Singapore, for a few days and is then erased.</li>
            <li><strong>Use:</strong> we use these photos only to answer your question, never for advertising.</li>
            <li><strong>Voice:</strong> when you speak a question, your browser or phone turns the sound into text, and may send it to its maker, such as Google or Apple, to do so. RajyaRank never receives the sound, only the words.</li>
          </ul>

          <h2>10. Contact</h2>
          <p>For privacy questions, please reach out via our Contact page.</p>
        </>
      )}
    </LegalPageLayout>
  );
}
