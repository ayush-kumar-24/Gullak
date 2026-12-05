package in.gullak.app;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Pulls amount, direction and counterparty out of UPI-app notifications and bank SMS. Pure Java (unit-testable). */
final class PaymentParser {
    private PaymentParser() {}

    static final class Result {
        final String type;    // "expense" or "income"
        final double amount;
        final String party;   // payee / payer, may be ""

        Result(String type, double amount, String party) {
            this.type = type;
            this.amount = amount;
            this.party = party;
        }
    }

    private static final Pattern AMOUNT = Pattern.compile("(?:₹|\\bRs\\.?|\\bINR)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern DEBIT = Pattern.compile("\\b(paid|sent|debited|spent|payment of|payment to|transferred|withdrawn|purchase)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern CREDIT = Pattern.compile("\\b(received|credited)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern IGNORE = Pattern.compile(
        "(request|requested|is due|due on|due date|reminder|bill generated|statement|offer|cashback|reward|win |won |failed|declined|unsuccessful|otp|will be debited|to be debited|autopay|mandate|pending|refund initiated|minimum amount|emi of .* is due)",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern BANKISH = Pattern.compile("(a/c|acct|account|card|upi|vpa|bank|xx\\d{2,})", Pattern.CASE_INSENSITIVE);
    private static final Pattern TO = Pattern.compile(
        "\\b(?:to|at|towards)\\s+([A-Za-z0-9][A-Za-z0-9 .&'@_\\-]{1,40}?)(?=\\s+(?:on|via|using|from|for|ref|upi|txn|avl|bal|is|has|was|dated)\\b|[.,;:!(]|\\s*$)",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern FROM = Pattern.compile(
        "\\bfrom\\s+([A-Za-z0-9][A-Za-z0-9 .&'@_\\-]{1,40}?)(?=\\s+(?:on|via|using|to|for|ref|upi|txn|avl|bal|is|has|was|dated)\\b|[.,;:!(]|\\s*$)",
        Pattern.CASE_INSENSITIVE);

    static Result parse(String text, boolean fromSms) {
        if (text == null) return null;
        String s = text.replace('\n', ' ').replaceAll("\\s+", " ").trim();
        if (s.isEmpty() || IGNORE.matcher(s).find()) return null;
        if (fromSms && !BANKISH.matcher(s).find()) return null;

        Matcher am = AMOUNT.matcher(s);
        if (!am.find()) return null;
        double amount;
        try {
            amount = Double.parseDouble(am.group(1).replace(",", ""));
        } catch (NumberFormatException e) {
            return null;
        }
        if (amount <= 0 || amount > 10_000_000) return null;

        Matcher d = DEBIT.matcher(s), c = CREDIT.matcher(s);
        boolean debit = d.find(), credit = c.find();
        String type;
        if (debit && credit) {
            // e.g. "debited from your a/c ... credited to Ramesh": whichever word comes first wins
            type = d.start() <= c.start() ? "expense" : "income";
        } else if (debit) {
            type = "expense";
        } else if (credit) {
            type = "income";
        } else {
            return null;
        }

        String party = "";
        Matcher pm = ("expense".equals(type) ? TO : FROM).matcher(s);
        while (pm.find()) {
            String cand = clean(pm.group(1));
            if (!cand.isEmpty() && !looksLikeAccount(cand)) { party = cand; break; }
        }
        return new Result(type, amount, party);
    }

    private static String clean(String p) {
        String t = p.trim().replaceAll("[\\s.\\-]+$", "");
        if (t.matches("(?i)(you|your|your a/c|your account|a/c|account|bank|upi|vpa)")) return "";
        // Title-case shouty names like "RAMESH KIRANA STORE"
        if (t.equals(t.toUpperCase(Locale.ROOT)) && t.length() > 3 && !t.contains("@")) {
            StringBuilder b = new StringBuilder();
            for (String w : t.toLowerCase(Locale.ROOT).split(" ")) {
                if (w.isEmpty()) continue;
                b.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1)).append(' ');
            }
            t = b.toString().trim();
        }
        return t;
    }

    private static boolean looksLikeAccount(String p) {
        return p.matches("(?i).*(a/c|acct|xx\\d|\\*\\*\\d|account).*");
    }
}
