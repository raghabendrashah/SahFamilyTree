(() => {
    const form = document.getElementById("person-form");
    const rows = document.getElementById("people-rows");
    const status = document.getElementById("page-status");
    const count = document.getElementById("people-count");
    const emptyState = document.getElementById("empty-state");
    const cancelButton = document.getElementById("cancel-edit");
    let people = [];

    function showStatus(message, isError = false) {
        status.textContent = message;
        status.classList.toggle("text-danger", isError);
        status.classList.toggle("text-success", !isError);
    }

    async function request(url, options = {}) {
        const response = await fetch(url, options);
        if (!response.ok) {
            let message = `Request failed (${response.status}).`;
            try {
                const problem = await response.json();
                message = problem.title || problem.detail || message;
                if (problem.errors) {
                    message += ` ${Object.values(problem.errors).flat().join(" ")}`;
                }
            } catch {
                // Keep the HTTP status message when the response has no JSON body.
            }
            throw new Error(message);
        }
        return response.status === 204 ? null : response.json();
    }

    function addCell(row, value) {
        const cell = document.createElement("td");
        cell.textContent = value || "—";
        row.append(cell);
        return cell;
    }

    function renderPeople() {
        rows.replaceChildren();
        count.textContent = `${people.length} ${people.length === 1 ? "person" : "people"}`;
        emptyState.hidden = people.length > 0;

        for (const person of people) {
            const row = document.createElement("tr");
            row.dataset.personId = person.id;
            addCell(row, person.name);
            addCell(row, person.relationship);
            addCell(row, person.childOf);
            addCell(row, person.partners);
            addCell(row, person.side);
            addCell(row, person.deceased ? `Deceased${person.deathYear ? ` · ${person.deathYear}` : ""}` : "Living");
            addCell(row, [person.birthYear, person.deathYear].filter(Boolean).join(" – "));
            addCell(row, [person.place, person.notes].filter(Boolean).join(" · "));

            const actions = document.createElement("td");
            actions.className = "text-nowrap";
            const edit = document.createElement("button");
            edit.className = "btn btn-sm btn-outline-primary me-2";
            edit.type = "button";
            edit.dataset.action = "edit";
            edit.textContent = "Edit";
            const remove = document.createElement("button");
            remove.className = "btn btn-sm btn-outline-danger";
            remove.type = "button";
            remove.dataset.action = "delete";
            remove.textContent = "Delete";
            actions.append(edit, remove);
            row.append(actions);
            rows.append(row);
        }
    }

    function resetForm() {
        form.reset();
        document.getElementById("person-id").value = "";
        document.getElementById("editor-heading").textContent = "Add a person";
        document.getElementById("save-person").textContent = "Save person";
        cancelButton.hidden = true;
    }

    function editPerson(person) {
        document.getElementById("person-id").value = person.id;
        document.getElementById("person-name").value = person.name;
        document.getElementById("person-relationship").value = person.relationship;
        document.getElementById("person-child-of").value = person.childOf;
        document.getElementById("person-partners").value = person.partners;
        document.getElementById("person-side").value = person.side;
        document.getElementById("person-gender").value = person.gender || "";
        document.getElementById("person-birth-year").value = person.birthYear || "";
        document.getElementById("person-place").value = person.place || "";
        document.getElementById("person-deceased").checked = person.deceased;
        document.getElementById("person-death-year").value = person.deathYear || "";
        document.getElementById("person-notes").value = person.notes || "";
        document.getElementById("editor-heading").textContent = `Edit ${person.name}`;
        document.getElementById("save-person").textContent = "Save changes";
        cancelButton.hidden = false;
        form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const personId = document.getElementById("person-id").value;
        const data = new FormData(form);
        const input = {
            name: String(data.get("name")).trim(),
            relationship: String(data.get("relationship")).trim(),
            childOf: String(data.get("childOf")).trim(),
            partners: String(data.get("partners")).trim(),
            side: String(data.get("side")),
            gender: String(data.get("gender")) || null,
            deceased: document.getElementById("person-deceased").checked,
            birthYear: data.get("birthYear") ? Number(data.get("birthYear")) : null,
            deathYear: data.get("deathYear") ? Number(data.get("deathYear")) : null,
            place: String(data.get("place")).trim(),
            notes: String(data.get("notes")).trim()
        };

        try {
            await request(personId ? `/api/people/${encodeURIComponent(personId)}` : "/api/people", {
                method: personId ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(input)
            });
            resetForm();
            await loadPeople();
            showStatus("Saved to the local SQLite database.");
        } catch (error) {
            showStatus(error.message, true);
        }
    });

    rows.addEventListener("click", async (event) => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const row = button.closest("tr");
        const person = people.find((item) => item.id === row.dataset.personId);
        if (!person) return;

        if (button.dataset.action === "edit") {
            editPerson(person);
            return;
        }

        if (!window.confirm(`Delete ${person.name} from this family record?`)) return;
        try {
            await request(`/api/people/${encodeURIComponent(person.id)}`, { method: "DELETE" });
            await loadPeople();
            showStatus("Person deleted.");
        } catch (error) {
            showStatus(error.message, true);
        }
    });

    cancelButton.addEventListener("click", resetForm);

    async function loadPeople() {
        people = await request("/api/people");
        renderPeople();
    }

    loadPeople().catch((error) => showStatus(`Could not load family records: ${error.message}`, true));
})();
