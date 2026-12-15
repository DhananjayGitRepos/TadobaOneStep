export interface EmailSafariEntry {
  safariDate: string;
  zoneName: string;
  shift: string;
  gypsyCount: number;
}

export interface EmailAccommodationEntry {
  resortName: string;
  roomCategory: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  villasCount?: number;
  mealPlan?: string;
}

export interface EmailBookingPayload {
  bookingId: string;
  bookingCode: string;
  customerId?: string;
  customerName: string;
  emailAddress: string;
  tourStartDate: string;
  tourEndDate: string;
  adults?: number;
  children?: number;
  totalGuests: number;
  safariEntries: EmailSafariEntry[];
  accommodationEntries: EmailAccommodationEntry[];
}

export interface EmailAgencyBrand {
  agencyName: string;
  contactNumber?: string;
  whatsappNumber?: string;
  emailAddress?: string;
  website?: string;
  officeAddress?: string;
}

function escapeHtml(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderWelcomeEmailSubject(
  booking: EmailBookingPayload,
  customSubject?: string,
  daysBefore = 3,
): string {
  if (customSubject && customSubject.trim()) {
    return customSubject
      .replace(/\[Customer Name\]/gi, booking.customerName)
      .replace(/\[Booking ID\]/gi, booking.bookingCode)
      .replace(/\[Days\]/gi, String(daysBefore));
  }
  return `Your Tadoba Wildlife Safari Adventure is Just ${daysBefore} Days Away!`;
}

export function renderWelcomeEmailHtml(
  booking: EmailBookingPayload,
  brand: EmailAgencyBrand,
  customIntro?: string,
): string {
  const agencyName = escapeHtml(brand.agencyName || 'Tadoba One Step Solution');
  const guestName = escapeHtml(booking.customerName);
  const bookingCode = escapeHtml(booking.bookingCode);
  const startDate = escapeHtml(booking.tourStartDate);
  const endDate = escapeHtml(booking.tourEndDate);
  const totalGuests = escapeHtml(booking.totalGuests);

  const introText = customIntro && customIntro.trim()
    ? escapeHtml(customIntro).replace(/\n/g, '<br/>')
    : `We are delighted that you have chosen us for your upcoming wildlife adventure at Tadoba Andhari Tiger Reserve. Your exciting journey into the wilderness begins soon — we are sharing your confirmed tour itinerary and travel checklist below for your convenience.`;

  const safariRows = (booking.safariEntries || [])
    .map(
      (s) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#111827;">${escapeHtml(s.safariDate)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#111827;font-weight:600;">${escapeHtml(s.zoneName)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#374151;">${escapeHtml(s.shift)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#111827;text-align:right;">${escapeHtml(s.gypsyCount)} Gypsy</td>
      </tr>`,
    )
    .join('');

  const accommodationRows = (booking.accommodationEntries || [])
    .map((a) => {
      const units =
        (a.roomsCount || 0) > 0 && (a.villasCount || 0) > 0
          ? `${a.roomsCount} Room(s), ${a.villasCount} Villa(s)`
          : (a.villasCount || 0) > 0
            ? `${a.villasCount} Villa(s)`
            : `${a.roomsCount || 1} Room(s)`;
      return `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#111827;font-weight:600;">${escapeHtml(a.resortName)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#374151;">${escapeHtml(a.roomCategory)}${a.mealPlan ? ` (${escapeHtml(a.mealPlan)})` : ''}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#374151;">${escapeHtml(a.checkInDate)} to ${escapeHtml(a.checkOutDate)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E5E7EB;font-size:13px;color:#111827;text-align:right;">${escapeHtml(units)}</td>
      </tr>`;
    })
    .join('');

  const contactItems: string[] = [];
  if (brand.contactNumber) contactItems.push(`Phone: ${escapeHtml(brand.contactNumber)}`);
  if (brand.whatsappNumber) contactItems.push(`WhatsApp: ${escapeHtml(brand.whatsappNumber)}`);
  if (brand.emailAddress) contactItems.push(`Email: ${escapeHtml(brand.emailAddress)}`);
  if (brand.website) contactItems.push(`Web: ${escapeHtml(brand.website)}`);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to Tadoba — ${agencyName}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F5F4;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4F5F4;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#1B4332;padding:28px 32px;color:#FFFFFF;">
              <div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#D8B48A;font-weight:600;">Wildlife Safari &amp; Tour Packages</div>
              <h1 style="margin:6px 0 0 0;font-size:22px;font-weight:700;color:#FFFFFF;">${agencyName}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 16px 32px;">
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#111827;">Dear <strong>${guestName}</strong>,</p>
              <p style="margin:0 0 14px 0;font-size:14px;line-height:1.65;color:#374151;">Greetings from <strong>${agencyName}</strong>!</p>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.65;color:#374151;">${introText}</p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E5E7EB;border-radius:6px;margin-bottom:22px;background-color:#FAFBF9;">
                <tr>
                  <td colspan="2" style="padding:10px 14px;background-color:#EDF2EE;border-bottom:1px solid #E5E7EB;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#1B4332;">Your Confirmed Tour Details</td>
                </tr>
                <tr>
                  <td style="padding:9px 14px;font-size:13px;color:#4B5563;width:40%;border-bottom:1px solid #E5E7EB;">Booking ID</td>
                  <td style="padding:9px 14px;font-size:13px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${bookingCode}</td>
                </tr>
                <tr>
                  <td style="padding:9px 14px;font-size:13px;color:#4B5563;border-bottom:1px solid #E5E7EB;">Guest Name</td>
                  <td style="padding:9px 14px;font-size:13px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${guestName}</td>
                </tr>
                <tr>
                  <td style="padding:9px 14px;font-size:13px;color:#4B5563;border-bottom:1px solid #E5E7EB;">Tour Dates</td>
                  <td style="padding:9px 14px;font-size:13px;color:#111827;border-bottom:1px solid #E5E7EB;">${startDate} to ${endDate}</td>
                </tr>
                <tr>
                  <td style="padding:9px 14px;font-size:13px;color:#4B5563;">Total Guests</td>
                  <td style="padding:9px 14px;font-size:13px;color:#111827;">${totalGuests} Guest(s)</td>
                </tr>
              </table>

              ${
                safariRows
                  ? `<div style="margin-bottom:22px;">
                      <div style="font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#1B4332;margin-bottom:8px;">Jungle Safari Details</div>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E5E7EB;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#F9FAFB;">
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Date</th>
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Safari Zone</th>
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Shift</th>
                            <th align="right" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Gypsies</th>
                          </tr>
                        </thead>
                        <tbody>${safariRows}</tbody>
                      </table>
                    </div>`
                  : ''
              }

              ${
                accommodationRows
                  ? `<div style="margin-bottom:22px;">
                      <div style="font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#1B4332;margin-bottom:8px;">Resort / Accommodation Details</div>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E5E7EB;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#F9FAFB;">
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Resort</th>
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Category</th>
                            <th align="left" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Stay Dates</th>
                            <th align="right" style="padding:9px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;color:#4B5563;">Units</th>
                          </tr>
                        </thead>
                        <tbody>${accommodationRows}</tbody>
                      </table>
                    </div>`
                  : ''
              }

              <div style="border:1px solid #E5E7EB;border-radius:6px;padding:16px 18px;background-color:#FDFBF7;margin-bottom:22px;">
                <div style="font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#7C5836;margin-bottom:8px;">Important Travel Reminders</div>
                <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.7;color:#374151;">
                  <li>Please carry valid government-issued photo identification for all guests (matching safari permit details).</li>
                  <li>Keep your safari booking confirmation and relevant resort vouchers accessible at entry gates.</li>
                  <li>Follow reporting times and gate instructions provided on your confirmed safari permit.</li>
                  <li>Observe all forest department rules, speed limits, and wildlife safety instructions.</li>
                  <li>Avoid littering, carrying single-use plastics, and maintain silence inside the reserve.</li>
                  <li>Contact our team anytime if you need assistance during your journey.</li>
                </ul>
              </div>

              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#374151;">We look forward to welcoming you to the wonderful wilderness of Tadoba. Thank you for choosing <strong>${agencyName}</strong>.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#1B4332;color:#E5E7EB;font-size:12px;line-height:1.6;">
              <div style="font-weight:700;color:#FFFFFF;font-size:13px;margin-bottom:4px;">Team ${agencyName}</div>
              <div style="color:#D8B48A;margin-bottom:6px;">Wildlife Safari &amp; Tour Packages — Tadoba Andhari Tiger Reserve</div>
              ${contactItems.length ? `<div>${contactItems.join(' &nbsp;|&nbsp; ')}</div>` : ''}
              ${brand.officeAddress ? `<div style="margin-top:4px;color:#D1D5DB;">${escapeHtml(brand.officeAddress)}</div>` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
