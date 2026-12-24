// Which addresses count as a school's (E140): universities and polytechnics use these endings. Server and screen share it.
export const isSchoolEmail = (email) => /@([a-z0-9-]+\.)+(edu\.ng|edu|ac\.[a-z]{2}|edu\.[a-z]{2})$/i.test(String(email ?? ''));
