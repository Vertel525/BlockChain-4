import { isAddress } from "ethers";
import { h } from "./dom.js";
import { userError } from "./errors.js";
import { eth, parseEthInput } from "./format.js";

const MAX_NOTE_LENGTH = 500;
const MAX_TITLE_LENGTH = 100;
const byteLength = (text) => new TextEncoder().encode(text).length;

const text = (label, limit) => (value) => {
  const trimmed = value.trim();
  if (!trimmed) throw userError(`Įrašyk: ${label}.`);
  if (byteLength(trimmed) > limit) throw userError(`Per ilgas tekstas (${label}). Lietuviškos raidės užima po 2 baitus, riba ${limit}.`);
  return trimmed;
};

const integer = (value) => {
  if (!/^\d{1,4}$/.test(value.trim())) throw userError("Dienų skaičių įrašyk sveikuoju skaičiumi.");
  return Number(value);
};

const amount = (value) => {
  try {
    return parseEthInput(value);
  } catch (error) {
    throw userError(error.message);
  }
};

const account = (value) => {
  if (!isAddress(value.trim())) throw userError("Arbitro adresas turi prasidėti 0x ir turėti 42 simbolius.");
  return value.trim();
};

export function openForm({ title, intro, fields, submitLabel, summary }) {
  const dialog = document.getElementById("dialog");
  return new Promise((resolve) => {
    let result = null;
    const inputs = {};
    const error = h("p", { class: "form-error", role: "alert" });
    const total = h("p", { class: "form-total" });

    const read = () => Object.fromEntries(fields.map(({ name, parse }) => [name, parse(inputs[name].value)]));
    const update = () => {
      error.textContent = "";
      if (!summary) return;
      try {
        total.textContent = summary(read());
      } catch {
        total.textContent = "";
      }
    };
    const submit = (event) => {
      event.preventDefault();
      try {
        result = read();
        dialog.close();
      } catch (problem) {
        error.textContent = problem.userMessage;
      }
    };

    const form = h("form", { onSubmit: submit, onInput: update, novalidate: true },
      h("h2", {}, title),
      intro && h("p", { class: "hint" }, intro),
      fields.map(({ name, label, hint, multiline, value = "", inputmode }) => {
        inputs[name] = h(multiline ? "textarea" : "input", {
          id: `field-${name}`, name, value, inputmode, autocomplete: "off", rows: multiline && 3,
          "aria-describedby": hint && `hint-${name}`,
        });
        return h("div", { class: "field" },
          h("label", { for: `field-${name}` }, label),
          inputs[name],
          hint && h("small", { id: `hint-${name}` }, hint));
      }),
      summary && total,
      error,
      h("div", { class: "form-actions" },
        h("button", { type: "button", onClick: () => dialog.close() }, "Uždaryti"),
        h("button", { id: "form-submit", class: "primary", type: "submit" }, submitLabel)));

    dialog.replaceChildren(form);
    dialog.addEventListener("close", () => resolve(result), { once: true });
    update();
    dialog.showModal();
  });
}

export const listItemForm = () => openForm({
  title: "Paskelbti daiktą",
  intro: "Paskelbus, kainos, užstato ir arbitro pakeisti nebegalima.",
  submitLabel: "Paskelbti daiktą",
  fields: [
    { name: "title", label: "Pavadinimas", parse: text("pavadinimas", MAX_TITLE_LENGTH) },
    { name: "pricePerDay", label: "Dienos kaina, ETH", inputmode: "decimal", parse: amount },
    { name: "deposit", label: "Užstatas, ETH", inputmode: "decimal", parse: amount },
    { name: "maxDays", label: "Ilgiausia nuoma, dienomis", inputmode: "numeric", value: "14", parse: integer },
    { name: "arbiter", label: "Arbitro adresas", hint: "Arbitras sprendžia ginčus dėl užstato. Tai negali būti tavo paskyra.", parse: account },
  ],
});

export const rentForm = (item) => openForm({
  title: `Nuomotis: ${item.title}`,
  intro: `Sumokėsi nuomą ir ${eth(item.deposit)} užstatą. Iki savininko patvirtinimo užklausą galėsi atšaukti.`,
  submitLabel: "Pateikti užklausą",
  fields: [{ name: "rentalDays", label: `Kiek dienų (iki ${item.maxDays})`, inputmode: "numeric", value: "1", parse: integer }],
  summary: ({ rentalDays }) => `Iš viso ${eth(item.pricePerDay * BigInt(rentalDays) + item.deposit)}`,
});

export const actionForms = {
  openClaim: (rental) => openForm({
    title: "Pareikšti pretenziją",
    intro: `Gali prašyti iki ${eth(rental.deposit - rental.lateFee)}. Tekstas bus viešas, asmens duomenų nerašyk.`,
    submitLabel: "Pareikšti pretenziją",
    fields: [
      { name: "amount", label: "Prašoma suma, ETH", inputmode: "decimal", parse: amount },
      { name: "reason", label: "Kas nutiko", multiline: true, parse: text("kas nutiko", MAX_NOTE_LENGTH) },
    ],
  }),
  claimNotReturned: (rental) => {
    const fee = (rental.rent / BigInt(rental.rentalDays)) * 2n;
    const lateFee = fee > rental.deposit ? rental.deposit : fee;
    const remaining = rental.deposit - lateFee;
    return openForm({
      title: "Pranešti, kad negrąžinta",
      intro: remaining > 0n
        ? `Iš užstato tau iškart priskiriama ${eth(lateFee)} už 2 vėlavimo dienas. Likę ${eth(remaining)} taps pretenzija. Tekstas bus viešas.`
        : `Mokestis už vėlavimą lygus visam užstatui (${eth(lateFee)}), todėl nuoma bus užbaigta iškart.`,
      submitLabel: "Pranešti, kad negrąžinta",
      fields: [{ name: "reason", label: "Paaiškinimas", multiline: true, parse: text("paaiškinimas", MAX_NOTE_LENGTH) }],
    });
  },
  disputeClaim: () => openForm({
    title: "Ginčyti pretenziją",
    intro: "Paaiškinimą matys arbitras ir visi kiti, asmens duomenų nerašyk.",
    submitLabel: "Ginčyti pretenziją",
    fields: [{ name: "response", label: "Kodėl nesutinki", multiline: true, parse: text("kodėl nesutinki", MAX_NOTE_LENGTH) }],
  }),
  resolveDispute: (rental) => openForm({
    title: "Priimti sprendimą",
    intro: `Savininkas prašo ${eth(rental.claimAmount)}. Įrašyk, kiek jam skiri. Likusi dalis grįš nuomininkui.`,
    submitLabel: "Priimti sprendimą",
    fields: [{ name: "awardedToOwner", label: "Savininkui, ETH", inputmode: "decimal", value: "0", parse: amount }],
  }),
};
