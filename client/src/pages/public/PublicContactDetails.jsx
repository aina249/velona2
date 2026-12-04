import React from "react";
import { usePublicContact, whatsappLink } from "../../lib/publicContact";

export function WhatsAppLink({ className = "", message }) {
  const c = usePublicContact();
  if (!c.whatsapp) return null;
  return (
    <a
      className={className}
      href={whatsappLink(message, c)}
      target="_blank"
      rel="noreferrer"
    >
      {c.whatsapp}
    </a>
  );
}

export function EmailLink({ className = "" }) {
  const c = usePublicContact();
  if (!c.email) return null;
  return (
    <a className={className} href={`mailto:${c.email}`}>
      {c.email}
    </a>
  );
}

export function FooterContactDetails() {
  const c = usePublicContact();
  return (
    <>
      {c.whatsapp ? <>WhatsApp : <WhatsAppLink className="vac-footer-link" /><br /></> : null}
      {c.email ? <>E-mail : <EmailLink className="vac-footer-link" /><br /></> : null}
      {c.address ? <>Cabinet : {c.address}<br /></> : null}
      Livraison : {c.deliveryArea}
    </>
  );
}
