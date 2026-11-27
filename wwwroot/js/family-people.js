(() => {
    const form = document.getElementById("person-form");
    const rows = document.getElementById("people-rows");
    const status = document.getElementById("page-status");
    const count = document.getElementById("visible-count");
    const emptyState = document.getElementById("empty-state");
    const cancelButton = document.getElementById("cancel-edit");
    const editor = document.querySelector(".person-editor");
    const treeCanvas = document.getElementById("tree-canvas");
    const treeStage = document.getElementById("tree-stage");
    const branchSelect = document.getElementById("branch-select");
    const treeMessage = document.getElementById("tree-message");
    const state = {
        people: [],
        families: [],
        relationshipIntent: null,
        filter: "all",
        query: "",
        relationshipMode: true,
        collapsed: new Set(),
        measuredHeights: new Map(),
        scale: 1,
        view: "tree",
        branch: "all",
        initialized: false,
        parentFamily: new Map(),
        descendantFamilies: new Map(),
        positions: new Map()
    };

    function showStatus(message, isError = false) {
        status.textContent = message;
        status.classList.toggle("is-error", isError);
        status.classList.toggle("is-success", !isError && Boolean(message));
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

    function sideLabel(side) {
        return ({
            "Father's side": "Father's side",
            "Mother's side": "Mother's side",
            "Spouse's family": "Spouse's family",
            "Your family": "Your family"
        })[side] || side || "Family";
    }

    function sideClass(side) {
        return ({
            "Father's side": "father",
            "Mother's side": "mother",
            "Spouse's family": "spouse",
            "Your family": "me"
        })[side] || "";
    }

    function isPersonVisible(person) {
        if (state.filter === "father" && person.side !== "Father's side" && person.side !== "Your family") return false;
        if (state.filter === "mother" && person.side !== "Mother's side" && person.side !== "Your family") return false;
        if (state.filter === "spouse" && person.side !== "Spouse's family" && person.side !== "Your family") return false;
        if (state.filter === "living" && person.deceased) return false;
        return true;
    }

    function addCell(row, value) {
        const cell = document.createElement("td");
        cell.textContent = value || "—";
        row.append(cell);
        return cell;
    }

    function addGenderMark(container, gender) {
        if (gender !== "Male" && gender !== "Female") return;
        const mark = document.createElement("span");
        mark.className = `gender-mark ${gender.toLowerCase()}`;
        mark.textContent = gender === "Male" ? "♂" : "♀";
        mark.setAttribute("role", "img");
        mark.setAttribute("aria-label", gender);
        container.append(mark);
    }

    function addPersonNameCell(row, person) {
        const cell = document.createElement("td");
        cell.append(document.createTextNode(person.name));
        addGenderMark(cell, person.gender);
        row.append(cell);
    }

    function fillParentsSelect(excludedId = "", selectedIds = []) {
        const select = document.getElementById("person-child-of");
        const selected = new Set(selectedIds);
        select.replaceChildren();
        const candidates = state.people
            .filter((person) => person.id !== excludedId)
            .sort((left, right) => left.name.localeCompare(right.name));

        if (!candidates.length) {
            const option = document.createElement("option");
            option.disabled = true;
            option.textContent = "No other people saved yet";
            select.append(option);
            return;
        }

        for (const person of candidates) {
            const option = document.createElement("option");
            option.value = person.id;
            option.textContent = `${person.name} — ${sideLabel(person.side)}`;
            option.selected = selected.has(person.id);
            select.append(option);
        }
    }

    function personMatchesQuery(person) {
        return !state.query || person.name.toLocaleLowerCase().includes(state.query.toLocaleLowerCase());
    }

    function renderList() {
        rows.replaceChildren();
        const allowed = new Set();
        const branch = state.branch === "all" ? null : state.families.find((family) => family.id === state.branch);

        if (branch) {
            for (const family of collectFamilyBranch(branch.id)) {
                family.partnerIds.concat(family.childIds).forEach((id) => allowed.add(id));
            }
        } else {
            state.people.forEach((person) => allowed.add(person.id));
        }

        const people = state.people.filter((person) =>
            allowed.has(person.id) && isPersonVisible(person) && personMatchesQuery(person));
        emptyState.hidden = people.length > 0;
        emptyState.textContent = state.people.length
            ? "No people match the selected family and search."
            : "No people saved yet. Add a person below to start your family tree.";

        for (const person of people) {
            const row = document.createElement("tr");
            addPersonNameCell(row, person);
            addCell(row, person.relationship || sideLabel(person.side));
            addCell(row, resolveMentionedPeople(person.childOf, person.id, person.side)
                .map((parent) => parent.name).join(" & "));
            addCell(row, person.partners);
            addCell(row, sideLabel(person.side));
            addCell(row, person.deceased ? `Deceased${person.deathYear ? ` · ${person.deathYear}` : ""}` : "Living");
            addCell(row, [person.birthYear, person.deathYear].filter(Boolean).join(" – "));
            addCell(row, [person.place, person.notes].filter(Boolean).join(" · "));

            const actions = document.createElement("td");
            const actionButtons = document.createElement("div");
            actionButtons.className = "person-row-actions";
            const addChild = document.createElement("button");
            addChild.className = "small-button";
            addChild.type = "button";
            addChild.textContent = "Add child";
            addChild.addEventListener("click", () => beginRelatedPerson(person, "child"));
            const addParent = document.createElement("button");
            addParent.className = "small-button";
            addParent.type = "button";
            addParent.textContent = "Add parent";
            addParent.addEventListener("click", () => beginRelatedPerson(person, "parent"));
            const edit = document.createElement("button");
            edit.className = "small-button";
            edit.type = "button";
            edit.textContent = "Edit";
            edit.addEventListener("click", () => editPerson(person));
            const remove = document.createElement("button");
            remove.className = "small-button danger-button";
            remove.type = "button";
            remove.textContent = "Delete";
            remove.addEventListener("click", () => deletePerson(person));
            actionButtons.append(addChild, addParent, edit, remove);
            actions.append(actionButtons);
            row.append(actions);
            rows.append(row);
        }
    }

    function resolveMentionedPeople(text, excludingId, preferredSide) {
        if (!text || /parentage not known|not known/i.test(text)) return [];

        const candidatesByName = new Map();
        for (const person of state.people) {
            if (person.id === excludingId) continue;
            const key = person.name.trim().toLocaleLowerCase();
            if (!key || candidatesByName.has(key)) continue;
            candidatesByName.set(key, person.name.trim());
        }

        const matches = [];
        for (const name of candidatesByName.values()) {
            const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const match = new RegExp(`(^|[^a-z0-9])(${escapedName})(?=$|[^a-z0-9])`, "i").exec(text);
            if (match) {
                matches.push({ name, start: match.index + match[1].length, length: match[2].length });
            }
        }
        matches.sort((a, b) => a.start - b.start || b.length - a.length);

        const selected = [];
        for (const match of matches) {
            if (selected.some((item) => match.start < item.start + item.length && item.start < match.start + match.length)) continue;
            const sameName = state.people.filter((person) => person.name.trim().toLocaleLowerCase() === match.name.toLocaleLowerCase());
            sameName.sort((a, b) =>
                Number(b.side === preferredSide) - Number(a.side === preferredSide) || a.id.localeCompare(b.id));
            selected.push({ ...match, person: sameName[0] });
        }

        return selected.filter((item) => item.person).map((item) => item.person);
    }

    function getPartnerIds(person) {
        return resolveMentionedPeople(person.partners, person.id).map((partner) => partner.id);
    }

    function familyKey(partnerIds) {
        return [...new Set(partnerIds)].sort().join("|");
    }

    function createFamilies() {
        const groups = new Map();
        const ensureFamily = (partnerIds) => {
            const ids = [...new Set(partnerIds)];
            if (!ids.length) return null;
            const key = familyKey(ids);
            if (!groups.has(key)) {
                groups.set(key, { id: key, partnerIds: ids, childIds: new Set() });
            }
            return groups.get(key);
        };

        for (const person of state.people) {
            const parents = resolveMentionedPeople(person.childOf, person.id, person.side);
            if (parents.length) {
                const parentIds = parents.map((parent) => parent.id);
                if (parentIds.length === 1) {
                    parentIds.push(...getPartnerIds(parents[0]));
                }
                ensureFamily(parentIds).childIds.add(person.id);
            }
        }

        for (const person of state.people) {
            const partners = getPartnerIds(person);
            if (partners.length) {
                ensureFamily([person.id, ...partners]);
            }
        }

        const appearsInFamily = new Set();
        for (const family of groups.values()) {
            family.partnerIds.concat([...family.childIds]).forEach((id) => appearsInFamily.add(id));
        }
        for (const person of state.people) {
            if (!appearsInFamily.has(person.id)) ensureFamily([person.id]);
        }

        state.families = [...groups.values()].map((family) => ({
            ...family,
            childIds: [...family.childIds].sort((a, b) => comparePeople(a, b))
        }));
        buildFamilyLinks();
        fillBranchSelect();
    }

    function comparePeople(leftId, rightId) {
        const left = state.people.find((person) => person.id === leftId);
        const right = state.people.find((person) => person.id === rightId);
        return (left?.name || "").localeCompare(right?.name || "") || leftId.localeCompare(rightId);
    }

    function buildFamilyLinks() {
        const familyByChild = new Map();
        const familiesByPartner = new Map();
        for (const family of state.families) {
            for (const childId of family.childIds) familyByChild.set(childId, family);
            for (const partnerId of family.partnerIds) {
                if (!familiesByPartner.has(partnerId)) familiesByPartner.set(partnerId, []);
                familiesByPartner.get(partnerId).push(family);
            }
        }

        state.parentFamily = new Map();
        state.descendantFamilies = new Map();
        for (const family of state.families) {
            const origins = family.partnerIds
                .map((personId) => ({ personId, family: familyByChild.get(personId) }))
                .filter((origin) => origin.family && origin.family.id !== family.id);
            origins.sort((a, b) => {
                const score = (personId) => {
                    const side = state.people.find((person) => person.id === personId)?.side;
                    return side === "Your family" ? 0 : side === "Father's side" ? 1 :
                        side === "Mother's side" ? 2 : side === "Spouse's family" ? 3 : 4;
                };
                return score(a.personId) - score(b.personId);
            });
            if (origins.length) state.parentFamily.set(family.id, origins[0].family.id);

            const visibleParents = origins.map((origin) => origin.family.id);
            for (const parentId of visibleParents) {
                if (!state.descendantFamilies.has(parentId)) state.descendantFamilies.set(parentId, []);
                state.descendantFamilies.get(parentId).push(family.id);
            }
        }
        for (const children of state.descendantFamilies.values()) {
            children.sort((a, b) => familyTitle(a).localeCompare(familyTitle(b)));
        }
    }

    function familyTitle(familyOrId) {
        const family = typeof familyOrId === "string"
            ? state.families.find((item) => item.id === familyOrId)
            : familyOrId;
        if (!family) return "Family";
        const names = family.partnerIds
            .map((id) => state.people.find((person) => person.id === id)?.name)
            .filter(Boolean);
        return names.length ? names.join(" & ") : "Family";
    }

    function fillBranchSelect() {
        const previous = state.branch;
        branchSelect.replaceChildren();
        const allOption = document.createElement("option");
        allOption.value = "all";
        allOption.textContent = "All families";
        branchSelect.append(allOption);
        for (const family of state.families) {
            const option = document.createElement("option");
            option.value = family.id;
            option.textContent = familyTitle(family);
            branchSelect.append(option);
        }
        state.branch = state.families.some((family) => family.id === previous) ? previous : "all";
        branchSelect.value = state.branch;
    }

    function collectFamilyBranch(startId) {
        const visited = new Set();
        const visit = (id) => {
            if (visited.has(id)) return;
            visited.add(id);
            for (const childId of state.descendantFamilies.get(id) || []) visit(childId);
        };
        visit(startId);
        return state.families.filter((family) => visited.has(family.id));
    }

    function visiblePeopleForFamily(family) {
        return family.partnerIds
            .concat(family.childIds)
            .map((id) => state.people.find((person) => person.id === id))
            .filter((person) => person && isPersonVisible(person));
    }

    function familyDimensions(family) {
        const visibleChildren = family.childIds
            .map((id) => state.people.find((person) => person.id === id))
            .filter((person) => person && isPersonVisible(person));
        const columns = Math.max(1, Math.min(4, visibleChildren.length));
        const rows = Math.ceil(visibleChildren.length / 4);
        return {
            width: Math.max(
                340,
                24 + columns * 164 + Math.max(0, columns - 1) * 8,
                24 + family.partnerIds.length * 182
            ),
            height: state.measuredHeights.get(family.id)
                ?? (state.collapsed.has(family.id) ? 142 : visibleChildren.length ? 180 + rows * 132 : 168),
            columns,
            rows,
            visibleChildren
        };
    }

    function familyTreeRoots() {
        const candidates = state.branch === "all"
            ? state.families
            : state.families.filter((family) => family.id === state.branch);
        if (state.branch !== "all") return candidates;
        return candidates.filter((family) => !state.parentFamily.has(family.id));
    }

    function makeTreeNode(family, visiting = new Set()) {
        if (visiting.has(family.id)) return null;
        const dimensions = familyDimensions(family);
        const nextVisiting = new Set(visiting);
        nextVisiting.add(family.id);
        const childFamilies = state.collapsed.has(family.id)
            ? []
            : (state.descendantFamilies.get(family.id) || [])
                .filter((id) => state.parentFamily.get(id) === family.id)
                .map((id) => state.families.find((item) => item.id === id))
                .filter(Boolean)
                .map((child) => makeTreeNode(child, nextVisiting))
                .filter(Boolean);
        const ownWidth = dimensions.width;
        const childrenWidth = childFamilies.reduce((sum, child) => sum + child.subtreeWidth, 0)
            + Math.max(0, childFamilies.length - 1) * 58;
        return {
            family,
            dimensions,
            children: childFamilies,
            subtreeWidth: Math.max(ownWidth, childrenWidth),
            x: 0,
            y: 0,
            depth: 0,
            width: ownWidth,
            height: dimensions.height
        };
    }

    function layoutTree(roots) {
        const levels = [];
        const subtreeWidth = roots.reduce((sum, root) => sum + root.subtreeWidth, 0)
            + Math.max(0, roots.length - 1) * 58;
        const canvasWidth = Math.max(treeStage.clientWidth, subtreeWidth + 180);

        function measure(node, depth) {
            node.depth = depth;
            levels[depth] = Math.max(levels[depth] || 0, node.height);
            node.children.forEach((child) => measure(child, depth + 1));
        }
        roots.forEach((root) => measure(root, 0));

        const yForDepth = [36];
        for (let depth = 1; depth < levels.length; depth++) {
            yForDepth[depth] = yForDepth[depth - 1] + levels[depth - 1] + 74;
        }

        function position(node, left, depth) {
            node.depth = depth;
            node.x = left + (node.subtreeWidth - node.width) / 2;
            node.y = yForDepth[depth] || 36;
            state.positions.set(node.family.id, node);
            const childrenWidth = node.children.reduce((sum, child) => sum + child.subtreeWidth, 0)
                + Math.max(0, node.children.length - 1) * 58;
            let childLeft = left + (node.subtreeWidth - childrenWidth) / 2;
            for (const child of node.children) {
                position(child, childLeft, depth + 1);
                childLeft += child.subtreeWidth + 58;
            }
        }

        let left = Math.max(90, (canvasWidth - subtreeWidth) / 2);
        for (const root of roots) {
            position(root, left, 0);
            left += root.subtreeWidth + 58;
        }
        const canvasHeight = (levels.reduce((sum, height) => sum + height, 0))
            + Math.max(0, levels.length - 1) * 74 + 80;
        return { width: canvasWidth, height: canvasHeight, roots, levels, yForDepth };
    }

    function makePersonCard(person) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = `person-card ${sideClass(person.side)}${person.deceased ? " deceased" : ""}`;
        if (!personMatchesQuery(person)) card.classList.add("is-dim");
        if (personMatchesQuery(person) && state.query) card.classList.add("is-match");
        card.title = `Edit ${person.name}`;
        card.setAttribute("aria-label", `${person.name}, ${person.relationship || sideLabel(person.side)}${person.deceased ? ", deceased" : ""}`);

        if (person.deceased) {
            const memorial = document.createElement("span");
            memorial.className = "memorial-label";
            memorial.textContent = person.deathYear ? `Died ${person.deathYear}` : "Memorial";
            card.append(memorial);
        }
        const name = document.createElement("span");
        name.className = "card-name";
        name.append(document.createTextNode(person.name));
        addGenderMark(name, person.gender);
        const relationship = document.createElement("span");
        relationship.className = "card-relation";
        relationship.textContent = state.relationshipMode
            ? person.relationship || sideLabel(person.side)
            : sideLabel(person.side);
        card.append(name, relationship);
        if (!person.birthYear && !person.place && !person.notes) {
            const hint = document.createElement("span");
            hint.className = "add-hint";
            hint.textContent = "Add details";
            card.append(hint);
        }
        card.addEventListener("click", () => editPerson(person));
        const entry = document.createElement("div");
        entry.className = "person-entry";
        const actions = document.createElement("div");
        actions.className = "person-entry-actions";
        for (const [label, relationship] of [["Add child", "child"], ["Add parent", "parent"]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "person-entry-action";
            button.textContent = label;
            button.setAttribute("aria-label", `${label} for ${person.name}`);
            button.addEventListener("click", (event) => {
                event.stopPropagation();
                beginRelatedPerson(person, relationship);
            });
            actions.append(button);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "person-entry-action danger-button";
        remove.textContent = "Delete";
        remove.setAttribute("aria-label", `Delete ${person.name}`);
        remove.addEventListener("click", (event) => {
            event.stopPropagation();
            deletePerson(person);
        });
        actions.append(remove);
        entry.append(card, actions);
        return entry;
    }

    function drawConnectors(layout) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "family-wires");
        svg.setAttribute("width", String(layout.width));
        svg.setAttribute("height", String(layout.height));
        svg.setAttribute("aria-hidden", "true");

        for (const [familyId, childNode] of state.positions) {
            const parentFamilyId = state.parentFamily.get(familyId);
            const parentNode = parentFamilyId && state.positions.get(parentFamilyId);
            if (parentNode) {
                addFamilyLink(svg, parentNode, childNode, false);
            }

            const family = childNode.family;
            for (const partnerId of family.partnerIds) {
                const alternateOrigin = state.families.find((candidate) =>
                    candidate.childIds.includes(partnerId) && candidate.id !== parentFamilyId);
                const originNode = alternateOrigin && state.positions.get(alternateOrigin.id);
                if (originNode) addFamilyLink(svg, originNode, childNode, true, partnerId);
            }
        }

        return svg;
    }

    function addFamilyLink(svg, parentNode, childNode, partnerBranch, anchorPersonId) {
        const family = parentNode.family;
        const anchorId = anchorPersonId || childNode.family.partnerIds.find((id) =>
            family.childIds.includes(id));
        const childIndex = parentNode.dimensions.visibleChildren.findIndex((person) => person.id === anchorId);
        if (childIndex < 0) return;
        const columns = parentNode.dimensions.columns;
        const innerWidth = parentNode.width - 24;
        const gap = 8;
        const cellWidth = (innerWidth - Math.max(0, columns - 1) * gap) / columns;
        const startX = parentNode.x + 12 + (childIndex % columns) * (cellWidth + gap) + cellWidth / 2;
        const startY = parentNode.y + parentNode.height;
        const endX = childNode.x + childNode.width / 2;
        const endY = childNode.y;
        const middleY = startY + Math.max(22, (endY - startY) / 2);
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("class", partnerBranch ? "family-link spouse-branch" : "family-link");
        path.setAttribute("d", `M${startX} ${startY}V${middleY}H${endX}V${endY}`);
        svg.append(path);
    }

    function renderFamilyUnit(node) {
        const { family, dimensions } = node;
        const visiblePartners = family.partnerIds
            .map((id) => state.people.find((person) => person.id === id))
            .filter((person) => person && isPersonVisible(person));
        const visibleChildren = dimensions.visibleChildren;
        if (!visiblePartners.length && !visibleChildren.length) return null;

        const unit = document.createElement("article");
        unit.className = "family-unit";
        if (state.collapsed.has(family.id)) unit.classList.add("is-collapsed");
        unit.dataset.familyId = family.id;
        unit.style.left = `${node.x}px`;
        unit.style.top = `${node.y}px`;
        unit.style.width = `${node.width}px`;
        unit.style.height = `${node.height}px`;
        unit.style.setProperty("--child-columns", String(dimensions.columns));

        const title = document.createElement("div");
        title.className = "unit-title";
        const titleText = document.createElement("span");
        titleText.textContent = `${familyTitle(family)} family`;
        title.append(titleText);

        const actions = document.createElement("div");
        actions.className = "unit-actions";
        const branchButton = document.createElement("button");
        branchButton.type = "button";
        branchButton.className = "unit-action";
        branchButton.textContent = "Show this branch";
        branchButton.addEventListener("click", () => {
            state.branch = family.id;
            branchSelect.value = family.id;
            renderViews();
        });
        actions.append(branchButton);

        if (family.childIds.length) {
            const collapseButton = document.createElement("button");
            collapseButton.type = "button";
            collapseButton.className = "unit-action";
            collapseButton.textContent = state.collapsed.has(family.id)
                ? `+${family.childIds.length} children`
                : "Collapse children";
            collapseButton.addEventListener("click", () => {
                if (state.collapsed.has(family.id)) state.collapsed.delete(family.id);
                else state.collapsed.add(family.id);
                renderViews();
            });
            actions.append(collapseButton);
        }
        title.append(actions);
        unit.append(title);

        const partnerRow = document.createElement("div");
        partnerRow.className = "partner-row";
        for (const partner of visiblePartners) partnerRow.append(makePersonCard(partner));
        if (visiblePartners.length > 1) {
            const partnerLink = document.createElement("span");
            partnerLink.className = "partner-link";
            partnerLink.setAttribute("aria-hidden", "true");
            partnerRow.append(partnerLink);
        }
        unit.append(partnerRow);

        if (family.childIds.length) {
            if (state.collapsed.has(family.id)) {
                const summary = document.createElement("div");
                summary.className = "collapsed-summary";
                summary.textContent = `+${family.childIds.length} children`;
                unit.append(summary);
            } else {
                const children = document.createElement("section");
                children.className = "children-group";
                const label = document.createElement("p");
                label.className = "children-label";
                label.textContent = `Children of ${familyTitle(family)}`;
                const grid = document.createElement("div");
                grid.className = "children-grid";
                grid.style.gridTemplateColumns = `repeat(${dimensions.columns}, minmax(0, 1fr))`;
                for (const child of visibleChildren) grid.append(makePersonCard(child));
                children.append(label, grid);
                unit.append(children);
            }
        }
        return unit;
    }

    function renderTree() {
        state.positions = new Map();
        const allRoots = familyTreeRoots()
            .map((family) => makeTreeNode(family))
            .filter(Boolean);
        const placed = new Set();
        const roots = [];
        const addRoot = (node) => {
            if (!node || placed.has(node.family.id)) return;
            roots.push(node);
            const mark = (current) => {
                if (placed.has(current.family.id)) return;
                placed.add(current.family.id);
                current.children.forEach(mark);
            };
            mark(node);
        };
        allRoots.forEach(addRoot);
        if (state.branch === "all") {
            for (const family of state.families) {
                if (!placed.has(family.id)) addRoot(makeTreeNode(family));
            }
        }

        const layout = layoutTree(roots);
        const generationLabels = document.createElement("div");
        generationLabels.className = "generation-labels";
        layout.levels.forEach((_, depth) => {
            const label = document.createElement("span");
            label.textContent = `Gen ${depth + 1}`;
            label.style.top = `${(layout.yForDepth[depth] || 36) + 8}px`;
            generationLabels.append(label);
        });

        treeCanvas.replaceChildren(generationLabels, drawConnectors(layout));
        treeCanvas.style.width = `${layout.width}px`;
        treeCanvas.style.height = `${layout.height}px`;
        treeCanvas.style.minHeight = `${layout.height}px`;
        treeCanvas.style.transform = `scale(${state.scale})`;
        let renderedUnits = 0;
        for (const node of state.positions.values()) {
            const unit = renderFamilyUnit(node);
            if (unit) {
                treeCanvas.append(unit);
                renderedUnits++;
            }
        }

        let dimensionsChanged = false;
        const unitsById = new Map([...treeCanvas.querySelectorAll(".family-unit")]
            .map((unit) => [unit.dataset.familyId, unit]));
        for (const node of state.positions.values()) {
            const unit = unitsById.get(node.family.id);
            if (!unit) continue;
            unit.style.height = "auto";
            const measuredHeight = unit.offsetHeight;
            unit.style.height = `${node.height}px`;
            if (measuredHeight !== node.height) {
                state.measuredHeights.set(node.family.id, measuredHeight);
                dimensionsChanged = true;
            }
        }
        if (dimensionsChanged) {
            renderTree();
            return;
        }

        const visibleIds = new Set();
        for (const node of state.positions.values()) {
            visiblePeopleForFamily(node.family).forEach((person) => visibleIds.add(person.id));
        }
        const peopleCount = state.people.filter(isPersonVisible).length;
        count.textContent = `${visibleIds.size} of ${peopleCount} people across ${renderedUnits} family units`;
        treeMessage.hidden = state.people.length > 0;
        treeMessage.textContent = state.people.length ? "" : "No people saved yet. Add a person below to start your family tree.";
    }

    function renderViews() {
        renderTree();
        renderList();
    }

    function setView(view) {
        state.view = view;
        document.getElementById("tree-view").hidden = view !== "tree";
        document.getElementById("list-view").hidden = view !== "list";
        document.getElementById("tree-mode").setAttribute("aria-pressed", String(view === "tree"));
        document.getElementById("list-mode").setAttribute("aria-pressed", String(view === "list"));
        document.getElementById("tree-mode").classList.toggle("is-active", view === "tree");
        document.getElementById("list-mode").classList.toggle("is-active", view === "list");
    }

    function resetForm() {
        form.reset();
        fillParentsSelect();
        state.relationshipIntent = null;
        document.getElementById("person-id").value = "";
        document.getElementById("editor-heading").textContent = "Add a person";
        document.getElementById("save-person").textContent = "Save person";
        cancelButton.hidden = true;
        editor.open = false;
    }

    function beginRelatedPerson(person, relationship) {
        resetForm();
        const parentIds = relationship === "child"
            ? [person.id, ...getPartnerIds(person)]
            : [];
        const existingParents = relationship === "parent"
            ? resolveMentionedPeople(person.childOf, person.id, person.side)
                .map((parent) => parent.name)
            : [];
        state.relationshipIntent = {
            type: relationship,
            personId: person.id,
            existingParents
        };
        fillParentsSelect("", parentIds);
        document.getElementById("person-name").value = "";
        document.getElementById("person-relationship").value = relationship === "child" ? "Child" : "Parent";
        document.getElementById("person-partners").value = "";
        document.getElementById("person-side").value = person.side;
        document.getElementById("editor-heading").textContent =
            `Add ${relationship} ${relationship === "child" ? `of ${person.name}` : `to ${person.name}`}`;
        document.getElementById("save-person").textContent = `Add ${relationship}`;
        cancelButton.hidden = false;
        editor.open = true;
        form.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("person-name").focus({ preventScroll: true });
    }

    function editPerson(person) {
        state.relationshipIntent = null;
        document.getElementById("person-id").value = person.id;
        document.getElementById("person-name").value = person.name;
        document.getElementById("person-relationship").value = person.relationship;
        const parentIds = resolveMentionedPeople(person.childOf, person.id, person.side)
            .map((parent) => parent.id);
        fillParentsSelect(person.id, parentIds);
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
        editor.open = true;
        form.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("person-name").focus({ preventScroll: true });
    }

    async function deletePerson(person) {
        if (!window.confirm(`Delete ${person.name} from this family record?`)) return;
        try {
            await request(`/api/people/${encodeURIComponent(person.id)}`, { method: "DELETE" });
            await loadPeople();
            showStatus("Person deleted.");
        } catch (error) {
            showStatus(error.message, true);
        }
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const personId = document.getElementById("person-id").value;
        const data = new FormData(form);
        const input = {
            name: String(data.get("name")).trim(),
            relationship: String(data.get("relationship")).trim(),
            childOf: Array.from(document.getElementById("person-child-of").selectedOptions)
                .map((option) => state.people.find((person) => person.id === option.value)?.name)
                .filter(Boolean).join(" & "),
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
            const intent = state.relationshipIntent;
            const url = intent?.type === "parent"
                ? `/api/people/${encodeURIComponent(intent.personId)}/parents`
                : personId ? `/api/people/${encodeURIComponent(personId)}` : "/api/people";
            const body = intent?.type === "parent"
                ? { parent: input, existingParents: intent.existingParents.join(" & ") }
                : input;
            await request(url, {
                method: intent?.type === "parent" || !personId ? "POST" : "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
            });
            resetForm();
            await loadPeople();
            showStatus("Saved to the local SQLite database.");
        } catch (error) {
            showStatus(error.message, true);
        }
    });

    cancelButton.addEventListener("click", resetForm);
    document.getElementById("tree-mode").addEventListener("click", () => setView("tree"));
    document.getElementById("list-mode").addEventListener("click", () => setView("list"));
    document.getElementById("relationship-mode").addEventListener("change", (event) => {
        state.relationshipMode = event.target.checked;
        renderViews();
    });
    document.querySelectorAll("[data-filter]").forEach((button) => {
        button.addEventListener("click", () => {
            state.filter = button.dataset.filter;
            document.querySelectorAll("[data-filter]").forEach((item) => {
                const active = item === button;
                item.classList.toggle("is-active", active);
                item.setAttribute("aria-pressed", String(active));
            });
            renderViews();
        });
    });
    document.getElementById("people-search").addEventListener("input", (event) => {
        state.query = event.target.value.trim();
        renderViews();
    });
    branchSelect.addEventListener("change", (event) => {
        state.branch = event.target.value;
        renderViews();
    });
    document.getElementById("show-all").addEventListener("click", () => {
        state.collapsed.clear();
        state.branch = "all";
        branchSelect.value = "all";
        renderViews();
    });
    document.getElementById("collapse-all").addEventListener("click", () => {
        state.families.filter((family) => family.childIds.length).forEach((family) => state.collapsed.add(family.id));
        renderViews();
    });
    document.getElementById("zoom-in").addEventListener("click", () => setScale(state.scale * 1.15));
    document.getElementById("zoom-out").addEventListener("click", () => setScale(state.scale / 1.15));
    document.getElementById("zoom-reset").addEventListener("click", () => {
        state.scale = 1;
        treeCanvas.style.transform = "scale(1)";
        treeStage.scrollTo({ left: 0, top: 0, behavior: "smooth" });
    });

    let pointers = new Map();
    let panStart = null;
    let pinchDistance = 0;
    treeStage.addEventListener("wheel", (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        setScale(state.scale * (event.deltaY < 0 ? 1.08 : 0.92));
    }, { passive: false });
    treeStage.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        treeStage.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 1) {
            panStart = {
                x: event.clientX,
                y: event.clientY,
                left: treeStage.scrollLeft,
                top: treeStage.scrollTop
            };
            treeStage.classList.add("is-dragging");
        } else if (pointers.size === 2) {
            panStart = null;
            const [first, second] = [...pointers.values()];
            pinchDistance = Math.hypot(first.x - second.x, first.y - second.y);
        }
    });
    treeStage.addEventListener("pointermove", (event) => {
        if (!pointers.has(event.pointerId)) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 1 && panStart) {
            treeStage.scrollLeft = panStart.left - (event.clientX - panStart.x);
            treeStage.scrollTop = panStart.top - (event.clientY - panStart.y);
        } else if (pointers.size === 2) {
            const [first, second] = [...pointers.values()];
            const distance = Math.hypot(first.x - second.x, first.y - second.y);
            if (pinchDistance) setScale(state.scale * distance / pinchDistance);
            pinchDistance = distance;
        }
    });
    const stopPointer = (event) => {
        pointers.delete(event.pointerId);
        if (pointers.size < 2) pinchDistance = 0;
        if (!pointers.size) {
            panStart = null;
            treeStage.classList.remove("is-dragging");
        }
    };
    treeStage.addEventListener("pointerup", stopPointer);
    treeStage.addEventListener("pointercancel", stopPointer);

    function setScale(value) {
        state.scale = Math.max(0.35, Math.min(1.7, value));
        treeCanvas.style.transform = `scale(${state.scale})`;
    }

    async function loadPeople() {
        state.people = await request("/api/people");
        fillParentsSelect();
        createFamilies();
        renderViews();
        if (!state.initialized) {
            const firstRoot = state.positions.get(familyTreeRoots()[0]?.id);
            requestAnimationFrame(() => {
                if (firstRoot) {
                    treeStage.scrollLeft = Math.max(0, firstRoot.x + firstRoot.width / 2 - treeStage.clientWidth / 2);
                }
                treeStage.scrollTop = 0;
                state.initialized = true;
            });
        }
    }

    loadPeople().catch((error) => {
        treeMessage.hidden = false;
        treeMessage.textContent = `Could not load family records: ${error.message}`;
        showStatus(`Could not load family records: ${error.message}`, true);
    });
})();
