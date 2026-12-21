// What the server returns for a new or reset admin account. The password is inside `message`, shown once.
export interface Handover {
  subject: string;
  message: string;
  whatsappPhone: string | null;
}

export interface HandoverView extends Handover {
  schoolName: string;
  adminName: string;
  adminEmail: string;
}
