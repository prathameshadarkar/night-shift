// 40 sample emails for the deadline test, each with the answer a careful person would give.
// Every sender, office and date is invented.
//
// The expected answer says what the email WRITES, not a finished calendar date:
// a missing year, time or zone is expected to stay missing, and a date that can be
// read two ways is expected to be reported as such.
import type { Need } from '@/core/deadlines';

export type ExpectedDate =
  | { kind: 'calendar'; day: number; month: number; year: number | null }
  /** "03/04": both readings possible. */
  | { kind: 'numeric'; first: number; second: number; year: number | null }
  /** "by Friday": the days it means, counted from the email's own sent date. Null when the email has no sent date. */
  | { kind: 'relative'; days: { year: number; month: number; day: number }[] | null }
  /** "by the 16th": a day with no month. */
  | { kind: 'day_only'; day: number };

export type ExpectedDeadline = {
  /** A few words from the sentence the deadline is in. */
  inSentence: string;
  date: ExpectedDate;
  /** A clock time, 'midnight', 'words' for "end of day" and the like, or null when none is written. */
  time: { hour: number; minute: number } | 'midnight' | 'words' | null;
  /** The zone the email states, 'ambiguous' when the words can mean several (IST, BST), or null when it states none. */
  zone: string | 'ambiguous' | null;
  /** True when the sentence sits in an older or forwarded message inside the email. */
  quoted?: boolean;
  /** What has to be asked before this can be saved. */
  needs: Need[];
};

export type DeadlineEmail = { id: string; about: string; text: string; expect: ExpectedDeadline[] };

export const DEADLINE_EMAILS: DeadlineEmail[] = [
  {
    id: 'd01',
    about: 'Everything stated: date, year, time and zone',
    text: `From: Office of the Registrar <registrar@northfield.example>
Date: Mon, 12 Jul 2027 10:02:11 -0400
Subject: Final transcript

Dear Asha,

Thank you for confirming your place. Please submit your final transcript by Friday, July 16, 2027 at 5:00 PM ET. You can upload it through the applicant portal.

Best regards,
Office of the Registrar`,
    expect: [{ inSentence: 'submit your final transcript', date: { kind: 'calendar', day: 16, month: 7, year: 2027 }, time: { hour: 17, minute: 0 }, zone: 'America/New_York', needs: [] }],
  },
  {
    id: 'd02',
    about: 'A date with no time and no time zone',
    text: `Subject: Housing deposit

Hello,

Your housing deposit of $500 is due on July 20, 2027. Payments can be made online or by wire.

Housing Office`,
    expect: [{ inSentence: 'housing deposit', date: { kind: 'calendar', day: 20, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd03',
    about: 'No year and no time zone',
    text: `Hi Asha,

Congratulations again on your admission. The deadline to accept your offer is August 1 at 11:59 PM. After that we release places to the waiting list.

Graduate Admissions`,
    expect: [{ inSentence: 'accept your offer', date: { kind: 'calendar', day: 1, month: 8, year: null }, time: { hour: 23, minute: 59 }, zone: null, needs: ['year', 'zone'] }],
  },
  {
    id: 'd04',
    about: 'Two deadlines in two sentences',
    text: `From: Student Health <health@northfield.example>
Date: Tue, 6 Jul 2027 14:20:00 -0400
Subject: Before you arrive

Hello Asha,

Two things from us. Your immunization form must be received by July 30, 2027. The insurance waiver is due August 20, 2027 at 5 PM Eastern Time.

Student Health Services`,
    expect: [
      { inSentence: 'immunization form', date: { kind: 'calendar', day: 30, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] },
      { inSentence: 'insurance waiver', date: { kind: 'calendar', day: 20, month: 8, year: 2027 }, time: { hour: 17, minute: 0 }, zone: 'America/New_York', needs: [] },
    ],
  },
  {
    id: 'd05',
    about: 'Two deadlines in one sentence',
    text: `Dear student,

The I-20 request form is due July 9, 2027, and the financial documents are due July 23, 2027. Late submissions delay your visa interview.

International Student Office`,
    expect: [
      { inSentence: 'I-20 request form', date: { kind: 'calendar', day: 9, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] },
      { inSentence: 'financial documents', date: { kind: 'calendar', day: 23, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] },
    ],
  },
  {
    id: 'd06',
    about: 'A date range: the deadline is the last day',
    text: `Subject: Fall registration

Hello,

Course registration is open from July 12 to July 16, 2027. Seats in popular electives go quickly, so plan ahead.

Academic Advising`,
    expect: [{ inSentence: 'Course registration is open', date: { kind: 'calendar', day: 16, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd07',
    about: 'A time with no date: "by 5 PM today"',
    text: `From: Harbor Street Bank <brooklyn@harborstreetbank.example>
Date: Thu, 15 Jul 2027 09:12:44 -0400
Subject: Your appointment

Hi Asha,

We can still hold Wednesday for you. Please reply by 5 PM today so we can keep the slot.

Thanks,
Downtown Brooklyn branch`,
    expect: [{ inSentence: 'Please reply by 5 PM today', date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 15 }] }, time: { hour: 17, minute: 0 }, zone: null, needs: ['zone'] }],
  },
  {
    id: 'd08',
    about: 'A relative day with a known sent date: "by this Friday"',
    text: `From: Financial Aid <aid@northfield.example>
Sent: Tuesday, July 13, 2027 3:41 PM
Subject: Scholarship acceptance

Dear Asha,

To keep your scholarship, please confirm your acceptance by this Friday. A short reply to this email is enough.

Financial Aid Office`,
    expect: [{ inSentence: 'confirm your acceptance', date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 16 }] }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd09',
    about: '"Next Friday" can mean two different days',
    text: `From: Department of Management <mgmt@northfield.example>
Date: Wed, 14 Jul 2027 11:00:00 -0400
Subject: Teaching assistant paperwork

Hello Asha,

HR needs your signed appointment letter by next Friday. Let me know if you have questions.

Department coordinator`,
    expect: [
      {
        inSentence: 'signed appointment letter',
        date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 16 }, { year: 2027, month: 7, day: 23 }] },
        time: null,
        zone: null,
        needs: ['which_day', 'time', 'zone'],
      },
    ],
  },
  {
    id: 'd10',
    about: 'No deadline: an event announcement',
    text: `Subject: Welcome week

Hello everyone,

Orientation begins on August 23, 2027 at 9 AM in Kimmel Hall. Bring your student ID. Lunch is provided.

Office of Student Life`,
    expect: [],
  },
  {
    id: 'd11',
    about: 'No deadline: a receipt',
    text: `Dear Asha,

We received your transcript on July 14, 2027. No further action is needed, and your file is now complete.

Office of the Registrar`,
    expect: [],
  },
  {
    id: 'd12',
    about: 'A new date above an older message that is quoted below it',
    text: `From: Housing Office <housing@northfield.example>
Date: Thu, 8 Jul 2027 16:05:00 -0400
Subject: Re: Housing form

Hi Asha,

No problem at all. The new deadline is July 23, 2027.

Housing Office

On Tue, Jul 6, 2027 at 9:15 AM Housing Office wrote:
> Hello,
> Please submit the housing form by July 16, 2027.
> Housing Office`,
    expect: [
      { inSentence: 'The new deadline is', date: { kind: 'calendar', day: 23, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] },
      { inSentence: 'submit the housing form', date: { kind: 'calendar', day: 16, month: 7, year: 2027 }, time: null, zone: null, quoted: true, needs: ['time', 'zone'] },
    ],
  },
  {
    id: 'd13',
    about: 'Day first or month first? 03/04 can be read both ways',
    text: `Hello Asha,

Please return the signed form by 03/04/2028. We cannot process late forms.

Exchange Programmes Office`,
    expect: [{ inSentence: 'return the signed form', date: { kind: 'numeric', first: 3, second: 4, year: 2028 }, time: null, zone: null, needs: ['order', 'time', 'zone'] }],
  },
  {
    id: 'd14',
    about: 'A numeric date that can be read only one way, with "EST" written on a summer date',
    text: `Subject: Tuition balance

Dear student,

Payment is due 07/16/2027 by 4:30 PM EST. A late fee applies after that.

Office of the Bursar`,
    expect: [{ inSentence: 'Payment is due', date: { kind: 'calendar', day: 16, month: 7, year: 2027 }, time: { hour: 16, minute: 30 }, zone: 'America/New_York', needs: ['zone_season'] }],
  },
  {
    id: 'd15',
    about: 'Day-first date with "BST", which is two different zones',
    text: `Dear Asha,

The deadline for your CAS statement is 16/07/2027 at 17:00 BST. Please log in to the applicant hub to upload it.

Admissions, Kingsbridge College`,
    expect: [{ inSentence: 'CAS statement', date: { kind: 'calendar', day: 16, month: 7, year: 2027 }, time: { hour: 17, minute: 0 }, zone: 'ambiguous', needs: ['zone'] }],
  },
  {
    id: 'd16',
    about: '"IST" can be India, Ireland or Israel',
    text: `Dear Candidate,

Kindly upload the documents by 10 August 2027, 6:00 PM IST. Incomplete uploads will not be considered.

Regards,
Scholarship Cell`,
    expect: [{ inSentence: 'upload the documents', date: { kind: 'calendar', day: 10, month: 8, year: 2027 }, time: { hour: 18, minute: 0 }, zone: 'ambiguous', needs: ['zone'] }],
  },
  {
    id: 'd17',
    about: 'Midnight: the start of that day or the end of it?',
    text: `Subject: Fellowship applications

Hello,

Applications close at midnight on July 31, 2027 (Pacific Time). We do not accept late applications.

Fellowships Office`,
    expect: [{ inSentence: 'Applications close', date: { kind: 'calendar', day: 31, month: 7, year: 2027 }, time: 'midnight', zone: 'America/Los_Angeles', needs: ['midnight'] }],
  },
  {
    id: 'd18',
    about: '"End of day Friday", with a known sent date',
    text: `From: Maple Court Leasing <office@maplecourt.example>
Date: Wed, 14 Jul 2027 13:30:00 -0400
Subject: Lease

Hi Asha,

The lease is attached. Please send the lease back by end of day Friday.

Maple Court Leasing`,
    expect: [{ inSentence: 'send the lease back', date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 16 }] }, time: 'words', zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd19',
    about: '"Close of business" on a written date',
    text: `Dear Asha,

Thank you for interviewing with us. We need your decision by close of business on July 19, 2027.

Talent team, Brightwater Analytics`,
    expect: [{ inSentence: 'We need your decision', date: { kind: 'calendar', day: 19, month: 7, year: 2027 }, time: 'words', zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd20',
    about: 'Counted in business days from the letter',
    text: `From: Student Accounts <accounts@northfield.example>
Date: Thu, 1 Jul 2027 08:45:00 -0400
Subject: Missing document

Dear student,

Your proof of address is missing. You must respond within 10 business days or your enrollment will be placed on hold.

Student Accounts`,
    expect: [{ inSentence: 'You must respond within', date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 15 }] }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd21',
    about: 'An old deadline replaced by a new one in the same sentence',
    text: `Hello Asha,

Good news. The deadline was July 9, but we have extended it to July 23, 2027. Please send the transcript whenever it is released.

Office of the Registrar`,
    expect: [{ inSentence: 'we have extended it', date: { kind: 'calendar', day: 23, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd22',
    about: 'A time that does not exist: the night the US clocks go forward',
    text: `Subject: Spring housing portal

Hello,

The portal closes at 2:30 AM Eastern Time on March 14, 2027. Please finish your selection before then.

Housing Office`,
    expect: [{ inSentence: 'The portal closes', date: { kind: 'calendar', day: 14, month: 3, year: 2027 }, time: { hour: 2, minute: 30 }, zone: 'America/New_York', needs: ['no_such_time'] }],
  },
  {
    id: 'd23',
    about: 'A time that happens twice: the night the US clocks go back',
    text: `Dear students,

Submissions are due by 1:30 AM ET on November 7, 2027. The system locks automatically.

Course staff`,
    expect: [{ inSentence: 'Submissions are due', date: { kind: 'calendar', day: 7, month: 11, year: 2027 }, time: { hour: 1, minute: 30 }, zone: 'America/New_York', needs: ['happens_twice'] }],
  },
  {
    id: 'd24',
    about: 'An ISO date with a fixed offset that is not a whole hour',
    text: `Hello,

Deadline: 2027-08-05 18:00 UTC+5:30. Please keep the acknowledgement for your records.

Examinations Branch`,
    expect: [{ inSentence: 'Deadline: 2027-08-05', date: { kind: 'calendar', day: 5, month: 8, year: 2027 }, time: { hour: 18, minute: 0 }, zone: 'Asia/Kolkata', needs: [] }],
  },
  {
    id: 'd25',
    about: 'The zone is stated once for the whole email',
    text: `Subject: Enrollment deposit

Dear Asha,

All times are Eastern Time. Your enrollment deposit is due July 28, 2027 at 3 PM.

Admissions`,
    expect: [{ inSentence: 'enrollment deposit', date: { kind: 'calendar', day: 28, month: 7, year: 2027 }, time: { hour: 15, minute: 0 }, zone: 'America/New_York', needs: [] }],
  },
  {
    id: 'd26',
    about: '"Local time" is not a time zone',
    text: `Hello,

Check-in forms are due by 9 AM local time on August 22, 2027. Bring a printed copy with you.

Residence Life`,
    expect: [{ inSentence: 'Check-in forms are due', date: { kind: 'calendar', day: 22, month: 8, year: 2027 }, time: { hour: 9, minute: 0 }, zone: null, needs: ['zone'] }],
  },
  {
    id: 'd27',
    about: 'A date written out in words',
    text: `Dear Ms Rao,

Please make sure the fee is paid no later than the thirtieth of July. We are unable to hold places beyond that.

Yours sincerely,
Accommodation Services`,
    expect: [{ inSentence: 'the fee is paid', date: { kind: 'calendar', day: 30, month: 7, year: null }, time: null, zone: null, needs: ['year', 'time', 'zone'] }],
  },
  {
    id: 'd28',
    about: 'A day with no month: "by the 16th"',
    text: `From: Alumni Office <alumni@northfield.example>
Date: Mon, 12 Jul 2027 12:00:00 -0400
Subject: Welcome reception

Hi Asha,

We would love to see you there. Kindly confirm your attendance by the 16th.

Alumni Office`,
    expect: [{ inSentence: 'confirm your attendance', date: { kind: 'day_only', day: 16 }, time: null, zone: null, needs: ['year', 'time', 'zone'] }],
  },
  {
    id: 'd29',
    about: 'The deadline is only in the subject line',
    text: `From: Office of the Bursar <bursar@northfield.example>
Subject: Reminder: tuition payment due August 2

Hello,

This is a friendly reminder about your balance. You can pay online at any time through the student portal.

Office of the Bursar`,
    expect: [{ inSentence: 'tuition payment due August 2', date: { kind: 'calendar', day: 2, month: 8, year: null }, time: null, zone: null, needs: ['year', 'time', 'zone'] }],
  },
  {
    id: 'd30',
    about: 'A deadline with no "by" or "due": "back Friday"',
    text: `From: Brightwater Analytics <talent@brightwater.example>
Date: Tue, 13 Jul 2027 17:20:00 -0400
Subject: Offer letter

Hi Asha,

Great speaking with you. We need the signed offer letter back Friday.

Talent team`,
    expect: [{ inSentence: 'signed offer letter back', date: { kind: 'relative', days: [{ year: 2027, month: 7, day: 16 }] }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd31',
    about: 'An event date and a deadline side by side',
    text: `Hello Asha,

The welcome dinner is on August 25, 2027. RSVP by August 18, 2027.

Graduate Student Association`,
    expect: [{ inSentence: 'RSVP by', date: { kind: 'calendar', day: 18, month: 8, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd32',
    about: '"You have until"',
    text: `Dear student,

You have until July 22, 2027 to pay the SEVIS fee. Bring the receipt to your visa interview.

International Student Office`,
    expect: [{ inSentence: 'to pay the SEVIS fee', date: { kind: 'calendar', day: 22, month: 7, year: 2027 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd33',
    about: 'No deadline: "closed until"',
    text: `Hello,

Thank you for your message. Our office is closed until July 6, 2027 for the holiday. We will reply when we return.

Office of the Registrar`,
    expect: [],
  },
  {
    id: 'd34',
    about: 'Abbreviations everywhere: "Thurs., Jul. 22nd, 2027, 12 noon CT"',
    text: `Hi,

Pls upload proof of funds by Thurs., Jul. 22nd, 2027, 12 noon CT. Thx!

Intl admissions`,
    expect: [{ inSentence: 'upload proof of funds', date: { kind: 'calendar', day: 22, month: 7, year: 2027 }, time: { hour: 12, minute: 0 }, zone: 'America/Chicago', needs: [] }],
  },
  {
    id: 'd35',
    about: 'The weekday and the date do not agree',
    text: `Dear Asha,

Your form is due Friday, July 15, 2027. Please do not wait until the last day.

Disability Resource Center`,
    expect: [{ inSentence: 'Your form is due', date: { kind: 'calendar', day: 15, month: 7, year: 2027 }, time: null, zone: null, needs: ['weekday_mismatch', 'time', 'zone'] }],
  },
  {
    id: 'd36',
    about: 'A zone that is 45 minutes off the hour',
    text: `Dear applicant,

Please pay the visa fee by 4:15 PM Nepal time on 9 August 2027. The counter does not take cards.

Consular section`,
    expect: [{ inSentence: 'pay the visa fee', date: { kind: 'calendar', day: 9, month: 8, year: 2027 }, time: { hour: 16, minute: 15 }, zone: 'Asia/Kathmandu', needs: [] }],
  },
  {
    id: 'd37',
    about: '24-hour time, named city, on the day the UK clocks change',
    text: `Hello,

The form closes at 23:59 London time on 28 March 2027. Good luck with your application.

Postgraduate Office`,
    expect: [{ inSentence: 'The form closes', date: { kind: 'calendar', day: 28, month: 3, year: 2027 }, time: { hour: 23, minute: 59 }, zone: 'Europe/London', needs: [] }],
  },
  {
    id: 'd38',
    about: 'A forwarded message',
    text: `FYI, see below. Can you handle this for me?

---------- Forwarded message ---------
From: Housing Office <housing@northfield.example>
Date: Mon, Jul 5, 2027 at 10:00 AM
Subject: Room selection

Room selection closes on July 12, 2027 at noon Eastern.

Housing Office`,
    expect: [{ inSentence: 'Room selection closes', date: { kind: 'calendar', day: 12, month: 7, year: 2027 }, time: { hour: 12, minute: 0 }, zone: 'America/New_York', quoted: true, needs: [] }],
  },
  {
    id: 'd39',
    about: '"May" the month next to "may" the verb',
    text: `Dear Asha,

You may submit the deferral form by May 3, 2028. Requests may take two weeks to review.

Graduate Admissions`,
    expect: [{ inSentence: 'submit the deferral form', date: { kind: 'calendar', day: 3, month: 5, year: 2028 }, time: null, zone: null, needs: ['time', 'zone'] }],
  },
  {
    id: 'd40',
    about: 'No deadline: a due date that has already been met',
    text: `Dear Asha,

Your payment due on July 20, 2027 was received on July 14, 2027. Thank you, and there is nothing more to do.

Office of the Bursar`,
    expect: [],
  },
];
