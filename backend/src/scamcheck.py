"""Warning-sign check for messages that promise a government benefit.

Fixed rules only: no model, no network call, no storage, no logging. The check
looks for common warning signs. It can miss scams and it never says a message
is safe: the lowest result is "no_signs".
"""

import ipaddress
import re
import unicodedata
from urllib.parse import urlsplit

MAX_TEXT_CHARS = 1000
OFFICIAL_SUFFIXES = (".gov.in", ".nic.in")

# --- text preparation -------------------------------------------------------

_ZERO_WIDTH = dict.fromkeys(map(ord, "​‌‍⁠﻿­"), None)
_WS = re.compile(r"[ \t\r\f\v]+")

_URL = re.compile(
    r"(?<![\w@.\-])"
    r"(?:(?P<scheme>https?://)|(?=[^\s/]*\.))"
    r"(?:[^\s/@]{1,100}@)?"
    r"(?:(?:[^\s./\\@:,;!?()<>\"'ऀ-ॿ]{1,63}\.)+[^\s./\\@:,;!?()<>\"'0-9ऀ-ॿ]{2,24}"
    r"|\d{1,3}(?:\.\d{1,3}){3})"
    r"(?::\d{1,5})?"
    r"(?:[/\\?#][^\s]*)?"
)
# A bare name (no http://, no www, no path) counts as a link only with a known ending,
# so that "fee.Pay" with a missing space is not read as a web address.
_BARE_TLDS = frozenset(
    "com in org net info xyz top online site link live app co me ly io cc shop club vip icu "
    "buzz work gq tk ml cf ga example test invalid".split()
)
_SHORTENERS = frozenset(
    "bit.ly tinyurl.com t.co goo.gl is.gd cutt.ly rb.gy ow.ly shorturl.at tiny.cc rebrand.ly".split()
)
_LOOKALIKE_WORDS = (
    "gov", "pmkisan", "pm-kisan", "kisan", "yojana", "yojna", "sarkari", "scheme", "aadhaar",
    "aadhar", "awas", "ujjwala", "svanidhi", "vishwakarma", "scholarship", "pmjay", "kyc",
)


def normalise(text):
    text = unicodedata.normalize("NFKC", text).translate(_ZERO_WIDTH)
    text = text.replace("’", "'")
    return _WS.sub(" ", text).strip()


def _split_clauses(text):
    """Split into short clauses so that a negation only covers its own clause."""
    text = re.sub(r"(?i)\brs\.", "rs ", text)  # "Rs. 99" must stay in one clause
    parts = re.split(
        r"(?:\.(?=\s|$)|[!?;\n।]|[,:](?!\d))+|\bbut\b|\botherwise\b|\blekin\b|\bwarna\b|लेकिन|वरना|अन्यथा",
        text,
    )
    return [p.strip() for p in parts if p and p.strip()]


# --- links ------------------------------------------------------------------

def _host_of(raw):
    # Browsers treat "\" like "/", so "evil.example\@x.gov.in" goes to evil.example.
    url = raw.replace("\\", "/")
    if not re.match(r"(?i)https?://", url):
        url = "http://" + url
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
    except ValueError:
        return "", False
    return host.rstrip(".").lower(), "@" in parts.netloc


def is_official_host(host):
    return host == "gov.in" or host.endswith(OFFICIAL_SUFFIXES)


def find_links(text):
    """Return (links, text_without_links). Each link: {"host", "kind", "https"}."""
    links, spans = [], []
    for match in _URL.finditer(text):
        raw = match.group(0).rstrip(".,;:!?)।")
        has_scheme = bool(match.group("scheme"))
        host, userinfo = _host_of(raw)
        if not host:
            continue
        lower = raw.lower()
        if not has_scheme:
            if "@" in raw.split("/")[0]:
                continue  # an e-mail address, not a link
            explicit = lower.startswith("www.") or "/" in raw
            if not explicit and host.rsplit(".", 1)[-1] not in _BARE_TLDS:
                continue
        try:
            ipaddress.ip_address(host)
            is_ip = True
        except ValueError:
            is_ip = False

        if userinfo:
            kind = "disguised"
        elif is_ip:
            kind = "ip_address"
        elif not host.isascii() or "xn--" in host:
            kind = "lookalike"
        elif is_official_host(host):
            kind = "official"
        elif host in _SHORTENERS:
            kind = "shortened"
        elif any(word in host for word in _LOOKALIKE_WORDS):
            kind = "lookalike"
        else:
            kind = "not_official"
        links.append({"host": host[:100], "kind": kind, "https": lower.startswith("https://")})
        spans.append((match.start(), match.start() + len(raw)))

    cleaned, last = [], 0
    for start, end in spans:
        cleaned.append(text[last:start])
        cleaned.append(" LINK ")
        last = end
    cleaned.append(text[last:])
    return links, "".join(cleaned)


# --- wording rules ----------------------------------------------------------

def _rx(*parts):
    return re.compile("|".join(parts), re.IGNORECASE)


SECRET = _rx(
    r"\botp\b", r"\bupi[\s\-]?pin\b", r"\bpin\b(?!\s*code)", r"\bcvv\b", r"\bpassword\b",
    r"\bmpin\b", r"one[\s\-]time password",
    r"\b\d[\s\-]?digit (?:code|number)\b", r"\b(?:verification|security|secret) code\b",
    r"\bcode (?:you|jo|aaya|aya)\b", r"\bcode (?:that|which) (?:just )?came\b", r"\b(?:jo|aaya|aya) code\b", "आया (?:हुआ )?कोड", "गुप्त कोड", "ओटीपी", "ओ\\.टी\\.पी", r"पिन(?!\s*कोड)", "पासवर्ड", "सीवीवी",
)
BANK_CARD = _rx(
    r"\bcard (?:number|details|no)\b", r"\batm\b", r"\b(?:debit|credit) card\b", r"\bbank (?:account|details|a/c)\b",
    r"\baccount (?:number|no)\b", r"\bifsc\b",
    "एटीएम", "कार्ड नंबर", "कार्ड की जानकारी", "कार्ड का विवरण", "डेबिट कार्ड", "क्रेडिट कार्ड",
    "बैंक खाता", "बैंक खाते", "खाता नंबर", "खाता संख्या", "बैंक विवरण",
)
# A request that points back at something mentioned before: "send it", "इसे भेजें".
POINTS_BACK = _rx(
    r"\b(?:send|share|tell|enter|provide|give|forward|reply|type|submit|disclose)\s+(?:it|them|this|that)\b",
    r"(?:इसे|इसको|उसे|उसको|इन्हें|उन्हें)\s*(?:भेज|बता|दें|डाल|दीजिए)",
    r"\b(?:bhejo|bhejiye|bhejein|batao|bataiye|bataen|dijiye|daalo)\s+(?:ise|isko|use|unhe|inhe)\b",
)
PERSONAL = _rx(
    r"\baadh?aar\b(?:\s*(?:card|number|no))", r"bank (?:account )?details", r"account (?:number|no)\b",
    r"card (?:number|details)", r"\bpan (?:card|number)\b", "आधार (?:नंबर|संख्या|कार्ड)",
    "बैंक (?:विवरण|डिटेल|खाता नंबर|खाता संख्या)", "खाता (?:नंबर|संख्या)",
)
ASK = _rx(
    r"\b(?:share|send|tell|enter|provide|give|submit|forward|reply|type|confirm|verify|update|disclose)\b",
    r"\b(?:bataye[in]*|batao|bataiye|bataen|bhejo|bheje[in]*|bhejiye|daale?[in]*|dalo|dijiye)\b",
    r"\b(?:bata|bhej)\s?(?:do|de|dena|dijiye)\b", r"\b(?:read (?:me|out)|revert with|reply with|tell me|whatsapp me|need your)\b",
    "बता (?:दें|दीजिए|दो)", "भेज (?:दें|दीजिए|दो)", "(?:बताना|देना|भेजना) होगा",
    "बताएं", "बताएँ", "बताइए", "बताइये", "बताओ", "भेजें", "भेजे", "भेजो", "भेजिए", "दें", "डालें", "डालो",
    "डालिए", "दर्ज करें", "साझा करें", "शेयर करें", "भरें", "भरे", "जमा करें",
)
NEGATED = _rx(
    r"\b(?:do not|don't|dont|never|will never|will not|won't)\b(?:\s+\w+){0,2}?\s+"
    r"(?:share|send|tell|disclose|give|enter|provide|reveal|ask|need|pay|deposit|transfer|install|download|click|forward)",
    r"\b(?:share|send|batao|bataye[in]*|bhejo|bheje[in]*|pay|install|download|dijiye)\b\s+(?:\w+\s+)?"
    r"(?:mat|na|nahi|nahin)\b",
    r"\b(?:mat|na|nahi|nahin)\s+(?:share|send|batao|batana|bataye[in]*|bhejo|bhejna|bheje[in]*|dein|dena|dijiye|karein|karna|kare[in]*)\b",
    r"(?:^|\s)(?:न|ना|मत|नहीं)\s+(?:\S+\s+)?(?:बताएं|बताएँ|बताइए|बताओ|बताना|भेजें|भेजे|भेजना|दें|देना|डालें|साझा|शेयर|करें|करे)",
    r"(?:साझा|शेयर|इंस्टॉल|डाउनलोड|भुगतान|क्लिक)\s+(?:न|ना|मत|नहीं)(?:\s|$)",
)

FEE_WORD = _rx(
    r"\b(?:fee|fees|charge|charges|deposit|advance|processing amount)\b", "शुल्क", "फीस", "फ़ीस",
)
PAY_ASK = _rx(
    r"\b(?:pay|deposit|transfer|send|submit)\b", r"\b(?:bhejo|bheje[in]*|bhejiye|jama kar(?:o|e[in]*))\b",
    "भुगतान करें", "भुगतान करना", "जमा करें", "जमा कराएं", "जमा करना", "जमा करो", "भेजें", "भेजिए", "भेजो",
)
NO_FEE = _rx(
    r"\bno\s+(?:\w+\s+)?(?:fee|fees|charge|charges)\b", r"\bfree of (?:cost|charge)\b",
    r"\b(?:fee|fees|charge|charges)\b.{0,20}\b(?:not required|nahi|nahin)\b", r"\bkoi\s+(?:fees?|shulk|charge)\s+nahi",
    "कोई (?:शुल्क|फीस|फ़ीस) नहीं", "(?:शुल्क|फीस|फ़ीस) नहीं", "निःशुल्क", "निशुल्क",
)
MONEY = re.compile(
    r"(?:₹|\brs\.?|\binr\b)\s*([\d,]{1,12})|([\d,]{1,12})\s*(?:/-|rupees\b|rupaye\b|रुपये|रुपए|रु\.)",
    re.IGNORECASE,
)
APK = _rx(r"\.apk\b", r"\bapk\b", r"\b(?:anydesk|any desk|teamviewer|team viewer|quicksupport|quick support|rustdesk)\b")
INSTALL = _rx(
    r"\b(?:install|download)\b.{0,30}\b(?:app|application|file|software)\b",
    r"\b(?:app|application)\b.{0,30}\b(?:install|download)\b",
    "(?:ऐप|एप|एप्प|ऐप्लिकेशन).{0,30}(?:डाउनलोड|इंस्टॉल|इन्स्टॉल)",
    "(?:डाउनलोड|इंस्टॉल|इन्स्टॉल).{0,30}(?:ऐप|एप|एप्प)",
)
RECEIVE = _rx(r"\b(?:receive|get|claim|credit|paane|pane)\b", "पाने", "प्राप्त", "पाएं", "पाएँ")
PIN_OR_SCAN = _rx(r"\bupi[\s\-]?pin\b", r"\bpin\b(?!\s*code)", r"\bscan\b", r"\bqr\b", "यूपीआई पिन", r"पिन(?!\s*कोड)", "स्कैन")
URGENT = _rx(
    r"within\s+\d+\s*(?:hours?|hrs?|minutes?|mins?)", r"\btoday only\b", r"\blast date (?:is )?today\b",
    r"\b(?:immediately|urgent|urgently|hurry|last chance|expires? (?:today|tonight|soon))\b",
    r"\b(?:turant|aaj hi|jaldi kare[in]*)\b", "तुरंत", "आज ही", "जल्दी करें", "आखिरी मौका", "अंतिम अवसर",
    r"\d+\s*घंटे? के (?:अंदर|भीतर)",
)
THREAT = _rx(
    r"will be (?:blocked|suspended|closed|disconnected|cancelled|stopped|frozen)",
    r"\bkyc\b.{0,20}\b(?:expired|pending|incomplete)\b", r"\b(?:arrest|arrested|legal action|police case)\b",
    r"\bband ho (?:jayega|jaega|jayegi|jaegi)\b", r"\bblock ho\b",
    "बंद (?:हो|कर) (?:जाएगा|जाएगी|दिया जाएगा|दी जाएगी)", "ब्लॉक (?:हो|कर)", "रोक (?:दी|दिया) (?:जाएगी|जाएगा)", "गिरफ्तार",
)
PRIZE = _rx(
    r"\b(?:you have won|you've won|you won|lucky winner|winner|lottery|lucky draw|prize)\b",
    r"\bfree (?:laptop|mobile|phone|smartphone|scooty|tablet|recharge)\b", r"\blottery lagi\b",
    "लॉटरी", "आप(?:ने)? जीत", "इनाम", "(?:मुफ्त|मुफ़्त|फ्री) (?:लैपटॉप|मोबाइल|स्मार्टफोन|स्कूटी|रिचार्ज)",
)
CONTACT = _rx(r"\b(?:call|whatsapp|contact|message)\b", "कॉल", "संपर्क", "व्हाट्सएप", "वॉट्सऐप")
PHONE = re.compile(r"(?<!\d)(?:\+?91[\s\-]?)?(\d{5}[\s\-]?\d{5})(?!\d)")

PM_KISAN = _rx(r"\bpm[\s\-]?kisan\b", r"kisan samman", "पीएम[\\s\\-]?किसान", "किसान सम्मान")
SCHEME_MENTIONS = {
    "pm-kisan": PM_KISAN,
    "pm-svanidhi": _rx(r"svanidhi", "स्वनिधि"),
    "pm-ujjwala": _rx(r"ujj?wala", "उज्ज्वला", "उज्जवला"),
    "pm-vishwakarma": _rx(r"vishwakarma", "विश्वकर्मा"),
    "pmay-g": _rx(r"awas yojana", r"\bpmay\b", "आवास योजना"),
    "post-matric-sc": _rx(r"scholarship", "छात्रवृत्ति"),
}

# --- explanations -----------------------------------------------------------

SIGNALS = {
    "ASKS_SECRET": ("high",
        "Asks for your OTP, PIN or password", "आपका OTP, PIN या पासवर्ड माँगा गया है",
        "No government scheme or bank needs these from you in a message or call.",
        "किसी सरकारी योजना या बैंक को संदेश या कॉल पर ये नहीं चाहिए होते।"),
    "ASKS_BANK_CARD": ("high",
        "Asks for bank account or card details", "बैंक खाता या कार्ड की जानकारी माँगी गई है",
        "No government scheme needs your bank account number, ATM card number or card details in a message or call.",
        "किसी सरकारी योजना को संदेश या कॉल पर बैंक खाता नंबर, ATM कार्ड नंबर या कार्ड की जानकारी नहीं चाहिए होती।"),
    "ASKS_MONEY": ("high",
        "Asks you to pay money", "आपसे पैसे देने को कहा गया है",
        "Be very careful when a benefit asks you to pay first.",
        "लाभ के नाम पर पहले पैसे माँगे जाएँ तो बहुत सावधान रहें।"),
    "REMOTE_APP": ("high",
        "Mentions an app file (APK) or a screen-sharing app", "ऐप फ़ाइल (APK) या स्क्रीन-शेयर ऐप का ज़िक्र है",
        "Such apps can let someone read your messages or control your phone.",
        "ऐसे ऐप से कोई आपके संदेश पढ़ सकता है या आपका फ़ोन चला सकता है।"),
    "PIN_TO_RECEIVE": ("high",
        "Says to enter a PIN or scan a code to receive money", "पैसे पाने के लिए PIN डालने या कोड स्कैन करने को कहा है",
        "You never need a UPI PIN to receive money. A PIN sends money out.",
        "पैसे पाने के लिए UPI PIN कभी नहीं डालना होता। PIN डालने से पैसे कटते हैं।"),
    "LINK_DISGUISED": ("high",
        "The link hides where it really goes", "लिंक असली पता छिपाता है",
        "The text before @ is not the website you will open.",
        "@ से पहले का हिस्सा वह वेबसाइट नहीं है जो खुलेगी।"),
    "LINK_LOOKALIKE": ("high",
        "The link looks official but is not", "लिंक सरकारी जैसा दिखता है, पर है नहीं",
        "Government websites end in gov.in or nic.in. This one does not.",
        "सरकारी वेबसाइट gov.in या nic.in पर खत्म होती है। यह नहीं होती।"),
    "LINK_IP": ("high",
        "The link is a bare number address", "लिंक सिर्फ़ अंकों वाला पता है",
        "Government services do not send links like this.",
        "सरकारी सेवाएँ ऐसे लिंक नहीं भेजतीं।"),
    "LINK_NOT_OFFICIAL": ("medium",
        "The link is not a government website", "लिंक सरकारी वेबसाइट का नहीं है",
        "Government websites end in gov.in or nic.in.",
        "सरकारी वेबसाइट gov.in या nic.in पर खत्म होती है।"),
    "LINK_SHORTENED": ("medium",
        "The link is shortened, so you cannot see where it goes", "छोटा किया गया लिंक है, असली पता नहीं दिखता",
        "Do not open it. Type the official address yourself.",
        "इसे न खोलें। सरकारी पता खुद लिखें।"),
    "ASKS_PERSONAL": ("medium",
        "Asks for Aadhaar, bank or card details", "आधार, बैंक या कार्ड की जानकारी माँगी गई है",
        "Share these only at an official office or website you opened yourself.",
        "यह जानकारी सिर्फ़ सरकारी दफ़्तर या खुद खोली गई सरकारी वेबसाइट पर दें।"),
    "INSTALL_APP": ("medium",
        "Asks you to install or download something", "कुछ इंस्टॉल या डाउनलोड करने को कहा है",
        "Install apps only from your phone's app store, after checking the publisher.",
        "ऐप सिर्फ़ ऐप स्टोर से, बनाने वाले का नाम जाँचकर इंस्टॉल करें।"),
    "URGENCY": ("medium",
        "Rushes you to act now", "आप पर तुरंत कदम उठाने का दबाव है",
        "Scammers rush people so they do not stop and ask.",
        "ठग जल्दी कराते हैं ताकि आप रुककर किसी से पूछ न सकें।"),
    "THREAT": ("medium",
        "Threatens that something will be stopped or blocked", "कुछ बंद या ब्लॉक होने की धमकी दी है",
        "Confirm at the official office or website before doing anything.",
        "कुछ करने से पहले सरकारी दफ़्तर या वेबसाइट पर पता करें।"),
    "PRIZE": ("medium",
        "Promises a prize or a free item", "इनाम या मुफ़्त चीज़ का वादा है",
        "Check on the official website that this offer really exists.",
        "सरकारी वेबसाइट पर जाँचें कि ऐसी कोई योजना सच में है या नहीं।"),
    "ASKS_CONTACT": ("medium",
        "Asks you to call or message a personal number", "किसी निजी नंबर पर कॉल या संदेश करने को कहा है",
        "Use only the helpline listed on the official website.",
        "सिर्फ़ सरकारी वेबसाइट पर लिखी हेल्पलाइन का उपयोग करें।"),
    "AMOUNT_MISMATCH": ("medium",
        "The amount does not match the official PM-KISAN guideline", "रकम पीएम-किसान के सरकारी नियम से नहीं मिलती",
        "The guideline says Rs 6,000 a year, paid as three instalments of Rs 2,000.",
        "सरकारी नियम के अनुसार साल में 6,000 रुपये, 2,000 की तीन किस्तों में मिलते हैं।"),
}
_LINK_CODES = {
    "disguised": "LINK_DISGUISED", "lookalike": "LINK_LOOKALIKE", "ip_address": "LINK_IP",
    "not_official": "LINK_NOT_OFFICIAL", "shortened": "LINK_SHORTENED",
}
ADVICE_EN = [
    "Do not share OTP, PIN or password. Do not pay. Do not install anything.",
    "Ask a trusted person or visit the government office before acting.",
    "If money has already gone, call 1930 now and report at cybercrime.gov.in.",
    "Report a suspicious call or message on Chakshu: sancharsaathi.gov.in",
]
ADVICE_HI = [
    "OTP, PIN या पासवर्ड न बताएं। पैसे न दें। कुछ भी इंस्टॉल न करें।",
    "कुछ करने से पहले किसी भरोसेमंद व्यक्ति या सरकारी दफ़्तर से पूछें।",
    "अगर पैसे कट चुके हैं तो तुरंत 1930 पर कॉल करें और cybercrime.gov.in पर शिकायत करें।",
    "संदिग्ध कॉल या संदेश की रिपोर्ट चक्षु पर करें: sancharsaathi.gov.in",
]
DISCLAIMER_EN = "This check looks for common warning signs. It can miss scams. It never confirms that a message is safe."
DISCLAIMER_HI = "यह जाँच सिर्फ़ आम खतरे के संकेत देखती है। यह किसी ठगी को चूक सकती है। यह कभी पक्का नहीं करती कि संदेश सुरक्षित है।"


def _amounts(text):
    values = []
    for match in MONEY.finditer(text):
        digits = (match.group(1) or match.group(2) or "").replace(",", "")
        if digits.isdigit():
            values.append(int(digits))
    return values


def _text_signals(text):
    found = set()
    secret_before = False
    for clause in _split_clauses(text):
        negated = bool(NEGATED.search(clause))
        secret_here = bool(SECRET.search(clause))
        if APK.search(clause) and not negated:
            found.add("REMOTE_APP")
        if negated:
            # "Never share your OTP, but send it to this officer": the warning is
            # negated, but the next clause still points back at it.
            secret_before = secret_here or secret_before
            continue
        asks = bool(ASK.search(clause))
        if asks and secret_here:
            found.add("ASKS_SECRET")
        if secret_before and POINTS_BACK.search(clause):
            found.add("ASKS_SECRET")
        secret_before = secret_here
        if asks and BANK_CARD.search(clause):
            found.add("ASKS_BANK_CARD")
        if asks and PERSONAL.search(clause):
            found.add("ASKS_PERSONAL")
        if not NO_FEE.search(clause):
            pay = bool(PAY_ASK.search(clause))
            fee = bool(FEE_WORD.search(clause))
            money = bool(MONEY.search(clause))
            if (pay and (money or fee)) or (fee and money):
                found.add("ASKS_MONEY")
        if INSTALL.search(clause):
            found.add("INSTALL_APP")
        if RECEIVE.search(clause) and PIN_OR_SCAN.search(clause):
            found.add("PIN_TO_RECEIVE")
        if URGENT.search(clause):
            found.add("URGENCY")
        if THREAT.search(clause):
            found.add("THREAT")
        if PRIZE.search(clause):
            found.add("PRIZE")
    if CONTACT.search(text) and any(PHONE.finditer(text)):
        found.add("ASKS_CONTACT")
    # A fee announced in one clause and demanded in the next ("Fee: Rs 99. Pay now").
    if "ASKS_MONEY" not in found and not NO_FEE.search(text) and not NEGATED.search(text):
        if FEE_WORD.search(text) and PAY_ASK.search(text):
            found.add("ASKS_MONEY")
    return found


def check_message(text, schemes=()):
    """Return the warning signs found in one message. Pure function."""
    clean = normalise(text)
    links, body = find_links(clean)
    found = _text_signals(body)
    for link in links:
        code = _LINK_CODES.get(link["kind"])
        if code:
            found.add(code)

    if PM_KISAN.search(body) and any(a >= 1000 and a not in (2000, 6000) for a in _amounts(body)):
        found.add("AMOUNT_MISMATCH")

    order = list(SIGNALS)
    signals = []
    for code in sorted(found, key=lambda c: (SIGNALS[c][0] != "high", order.index(c))):
        severity, title_en, title_hi, why_en, why_hi = SIGNALS[code]
        signals.append({"code": code, "severity": severity, "title_en": title_en,
                        "title_hi": title_hi, "why_en": why_en, "why_hi": why_hi})

    if any(s["severity"] == "high" for s in signals):
        level = "danger"
    elif signals:
        level = "caution"
    else:
        level = "no_signs"

    mentioned = []
    for scheme in schemes:
        pattern = SCHEME_MENTIONS.get(scheme["id"])
        if pattern is not None and pattern.search(body):
            mentioned.append({
                "id": scheme["id"], "name_en": scheme["name_en"], "name_hi": scheme["name_hi"],
                "official_url": scheme["source_url"], "rules_read_on": scheme["last_checked"],
            })

    return {
        "level": level,
        "signals": signals,
        "links": links[:5],
        "schemes": mentioned,
        "advice_en": ADVICE_EN,
        "advice_hi": ADVICE_HI,
        "disclaimer_en": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
    }
