<script setup lang="ts">
// Library: the catalogue, lending and returns, and reminders to the guardians of learners with overdue books.
// Lending and returns need library.issue. Reminders need library.message. Printing and CSV are paused while the school is frozen.
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'books' | 'loans'>('books');
const search = ref('');
const books = ref<any[]>([]);
const loans = ref<any[]>([]);
const loanStatus = ref<'open' | 'returned' | 'all'>('open');
const overdueOnly = ref(false);
const error = ref('');
const info = ref('');
const busy = ref(false);

const loanStatusItems = [
  { title: 'On loan', value: 'open' },
  { title: 'Returned', value: 'returned' },
  { title: 'All', value: 'all' },
];
const roleItems = ROLE_ITEMS;

// Book form (add and edit).
const bookDialog = ref(false);
const editingId = ref<string | null>(null);
const bookForm = reactive({ title: '', author: '', isbn: '', copies: 1, shelf: '' });

// Lend a copy. The borrower is picked from a search of learners and staff, and sent as "learner:<id>" or "staff:<id>".
const issueDialog = ref(false);
const issueForm = reactive({ bookId: '', borrower: null as string | null, issuedOn: todayIso(), dueOn: '' });
const borrowerSearch = ref('');
const borrowerItems = ref<{ title: string; value: string }[]>([]);

// Share a book note with other roles (messaging share).
const shareDialog = ref(false);
const shareTarget = ref<any>(null);
const shareForm = reactive({ toRoles: [] as string[], title: '' });

const bookItems = computed(() =>
  books.value.map((b) => ({ title: `${b.title} · ${b.available} of ${b.copies} free`, value: b.id, disabled: b.available < 1 })),
);

// A date N days from today, as YYYY-MM-DD on this device's clock.
function daysFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

async function loadBooks() {
  error.value = '';
  try {
    books.value = await api<any[]>('/library/books', { query: { q: search.value.trim() || undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadLoans() {
  error.value = '';
  try {
    loans.value = await api<any[]>('/library/loans', {
      query: { status: loanStatus.value, overdue: overdueOnly.value ? 'true' : undefined },
    });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNewBook() {
  editingId.value = null;
  Object.assign(bookForm, { title: '', author: '', isbn: '', copies: 1, shelf: '' });
  bookDialog.value = true;
}

function openEditBook(b: any) {
  editingId.value = b.id;
  Object.assign(bookForm, { title: b.title, author: b.author, isbn: b.isbn ?? '', copies: b.copies, shelf: b.shelf });
  bookDialog.value = true;
}

async function saveBook() {
  error.value = '';
  busy.value = true;
  const body = {
    title: bookForm.title.trim(),
    author: bookForm.author.trim(),
    isbn: bookForm.isbn.trim() || undefined,
    copies: Number(bookForm.copies),
    shelf: bookForm.shelf.trim(),
  };
  try {
    if (editingId.value) await api(`/library/books/${editingId.value}`, { method: 'PATCH', body });
    else await api('/library/books', { method: 'POST', body });
    bookDialog.value = false;
    info.value = 'Book saved.';
    await loadBooks();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openIssue(book?: any) {
  Object.assign(issueForm, { bookId: book?.id ?? '', borrower: null, issuedOn: todayIso(), dueOn: daysFromToday(14) });
  borrowerSearch.value = '';
  issueDialog.value = true;
}

// Searches learners and staff as the librarian types. Names only come back from the server.
watch(borrowerSearch, async (text) => {
  if (!text || text.trim().length < 2) return;
  try {
    const res = await api<any>('/library/borrowers', { query: { q: text.trim() } });
    const found = [
      ...res.learners.map((l: any) => ({ title: `${l.name} (${l.admissionNo}) · learner`, value: `learner:${l.id}` })),
      ...res.staff.map((s: any) => ({ title: `${s.name} · staff`, value: `staff:${s.id}` })),
    ];
    // Keep the borrower already chosen in the list, so the field still shows the name.
    const keep = borrowerItems.value.filter((i) => i.value === issueForm.borrower);
    borrowerItems.value = [...keep, ...found.filter((f) => !keep.some((k) => k.value === f.value))];
  } catch (e) {
    error.value = errorMessage(e);
  }
});

async function issueBook() {
  error.value = '';
  if (!issueForm.borrower) {
    error.value = 'Choose a learner or a staff member to borrow the book.';
    return;
  }
  const [kind, id] = issueForm.borrower.split(':');
  busy.value = true;
  try {
    await api('/library/loans', {
      method: 'POST',
      body: {
        bookId: issueForm.bookId,
        ...(kind === 'learner' ? { learnerId: id } : { userId: id }),
        issuedOn: issueForm.issuedOn || undefined,
        dueOn: issueForm.dueOn,
      },
    });
    issueDialog.value = false;
    info.value = 'Book lent out.';
    await Promise.all([loadBooks(), loadLoans()]);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function returnBook(loan: any) {
  error.value = '';
  try {
    await api(`/library/loans/${loan.id}/return`, { method: 'POST', body: {} });
    info.value = `${loan.bookTitle} returned.`;
    await Promise.all([loadBooks(), loadLoans()]);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function sendReminders() {
  error.value = '';
  info.value = '';
  try {
    const res = await api<any>('/library/overdue/message', { method: 'POST', body: {} });
    info.value = res.message;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function printOverdue() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/library/overdue.pdf', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'overdue-library-books.pdf');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/library/books/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'library-books.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openShare(b: any) {
  shareTarget.value = b;
  Object.assign(shareForm, { toRoles: [], title: `Library: ${b.title}` });
  shareDialog.value = true;
}

async function shareBook() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/library/books/${shareTarget.value.id}/share`, {
      method: 'POST',
      body: { toRoles: shareForm.toRoles, title: shareForm.title.trim() },
    });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles. It appears in their inbox.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadBooks, 300);
});
watch([loanStatus, overdueOnly], loadLoans);

onMounted(async () => {
  if (!auth.can('library.view')) return;
  await Promise.all([loadBooks(), loadLoans()]);
});
</script>

<template>
  <Gate perm="library.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Library</h1>
      <v-btn v-if="auth.can('library.edit')" variant="outlined" prepend-icon="mdi-plus" @click="openNewBook">Add book</v-btn>
      <v-btn v-if="auth.can('library.issue')" color="primary" prepend-icon="mdi-book-arrow-right" @click="openIssue()">Lend a book</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Printing and CSV exports are paused until the school's subscription balance is cleared.
    </v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="books">Catalogue</v-tab>
      <v-tab value="loans">Loans</v-tab>
    </v-tabs>

    <v-card v-if="tab === 'books'" class="mb-3">
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-text-field v-model="search" label="Search title, author or ISBN" prepend-inner-icon="mdi-magnify" hide-details clearable style="min-width: 220px" />
        <v-spacer />
        <v-btn v-if="auth.can('library.save')" variant="text" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="exportCsv">CSV</v-btn>
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Title</th>
            <th class="d-none d-sm-table-cell">Author</th>
            <th class="d-none d-sm-table-cell">Shelf</th>
            <th>Free</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in books" :key="b.id">
            <td>
              {{ b.title }}
              <div class="text-caption text-medium-emphasis d-sm-none">{{ b.author }} · shelf {{ b.shelf }}</div>
            </td>
            <td class="d-none d-sm-table-cell">{{ b.author }}</td>
            <td class="d-none d-sm-table-cell">{{ b.shelf }}</td>
            <td>{{ b.available }} of {{ b.copies }}</td>
            <td class="text-right text-no-wrap">
              <v-btn v-if="auth.can('library.edit')" icon="mdi-pencil" variant="text" size="small" aria-label="Edit book" @click="openEditBook(b)" />
              <v-btn v-if="auth.can('library.issue') && b.available > 0" variant="text" size="small" color="primary" @click="openIssue(b)">Lend</v-btn>
              <v-btn v-if="auth.can('library.share')" icon="mdi-share-variant" variant="text" size="small" aria-label="Share book" @click="openShare(b)" />
            </td>
          </tr>
          <tr v-if="!books.length">
            <td colspan="5" class="text-medium-emphasis">No books match. Add the first book to the catalogue.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-card v-else>
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-select v-model="loanStatus" :items="loanStatusItems" label="Show" hide-details style="min-width: 160px" />
        <v-switch v-model="overdueOnly" label="Overdue only" hide-details color="primary" />
        <v-spacer />
        <v-btn
          v-if="auth.can('library.print')"
          variant="text"
          prepend-icon="mdi-file-pdf-box"
          :disabled="billing.frozen"
          @click="printOverdue"
        >
          Overdue list
        </v-btn>
        <v-btn
          v-if="auth.can('library.message')"
          variant="outlined"
          prepend-icon="mdi-message-text"
          @click="sendReminders"
        >
          Remind guardians
        </v-btn>
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Book</th>
            <th>Borrower</th>
            <th class="d-none d-sm-table-cell">Issued</th>
            <th>Due</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in loans" :key="l.id">
            <td>{{ l.bookTitle }}</td>
            <td>
              {{ l.borrowerName }}
              <div class="text-caption text-medium-emphasis">{{ l.borrowerKind === 'learner' ? l.admissionNo : 'Staff' }}</div>
            </td>
            <td class="d-none d-sm-table-cell">{{ shortDate(l.issuedOn) }}</td>
            <td>{{ shortDate(l.dueOn) }}</td>
            <td>
              <v-chip v-if="l.returnedOn" size="small" variant="tonal">Returned {{ shortDate(l.returnedOn) }}</v-chip>
              <v-chip v-else-if="l.overdue" size="small" color="error" variant="tonal">{{ l.daysLate }} days late</v-chip>
              <v-chip v-else size="small" variant="tonal" color="primary">On loan</v-chip>
            </td>
            <td class="text-right">
              <v-btn
                v-if="!l.returnedOn && auth.can('library.issue')"
                variant="text"
                size="small"
                color="primary"
                @click="returnBook(l)"
              >
                Return
              </v-btn>
            </td>
          </tr>
          <tr v-if="!loans.length">
            <td colspan="6" class="text-medium-emphasis">No loans for this filter.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="bookDialog" max-width="520">
      <v-card>
        <v-card-title>{{ editingId ? 'Edit book' : 'Add book' }}</v-card-title>
        <v-card-text>
          <v-text-field v-model="bookForm.title" label="Title" />
          <v-text-field v-model="bookForm.author" label="Author" />
          <v-text-field v-model="bookForm.isbn" label="ISBN (optional)" hint="10 or 13 digits" persistent-hint />
          <v-row dense>
            <v-col cols="6">
              <v-text-field v-model.number="bookForm.copies" type="number" min="1" label="Copies" />
            </v-col>
            <v-col cols="6">
              <v-text-field v-model="bookForm.shelf" label="Shelf" />
            </v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="bookDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="bookForm.title.trim().length < 2 || !bookForm.shelf.trim()" @click="saveBook">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="issueDialog" max-width="520">
      <v-card>
        <v-card-title>Lend a book</v-card-title>
        <v-card-text>
          <v-select v-model="issueForm.bookId" :items="bookItems" label="Book" />
          <v-autocomplete
            v-model="issueForm.borrower"
            v-model:search="borrowerSearch"
            :items="borrowerItems"
            label="Borrower"
            hint="Type at least two letters of a name or admission number"
            persistent-hint
            no-filter
            clearable
          />
          <v-row dense>
            <v-col cols="6">
              <v-text-field v-model="issueForm.issuedOn" type="date" label="Issued on" />
            </v-col>
            <v-col cols="6">
              <v-text-field v-model="issueForm.dueOn" type="date" label="Due on" />
            </v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="issueDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!issueForm.bookId || !issueForm.borrower || !issueForm.dueOn" @click="issueBook">Lend</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520">
      <v-card>
        <v-card-title>Share book</v-card-title>
        <v-card-text>
          <v-select v-model="shareForm.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
          <v-text-field v-model="shareForm.title" label="Title" />
          <p class="text-caption text-medium-emphasis">The title, author, shelf and free copies go to the chosen roles' inbox.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareForm.toRoles.length || shareForm.title.trim().length < 3" @click="shareBook">Share</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </Gate>
</template>
