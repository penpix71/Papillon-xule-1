// Every role the app knows, with the name shown to people. The user, access and sign-up screens all read this list.
export const ROLE_ITEMS = [
  { title: 'Head teacher', value: 'head_teacher' },
  { title: 'DOS', value: 'dos' },
  { title: 'HOD', value: 'hod' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Teacher', value: 'teacher' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
  { title: 'IT admin', value: 'it_admin' },
];

// The roles a person can ask for when they sign up. The school gives the others itself.
export const SIGNUP_ROLE_ITEMS = [
  { title: 'Subject teacher', value: 'teacher' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Head of department', value: 'hod' },
  { title: 'Director of studies', value: 'dos' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
];
