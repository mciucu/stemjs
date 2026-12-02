// createElement collects a tag's children into an array however many are written, so an element that mutates them in
// place declares them as one. A lone child is checked as that array's one entry (stem-ts's jsxChildrenCollected), where
// TypeScript would check it against the whole array. A child that doesn't belong there reports, alone or in company.

import {UI, UIElement, type UIChild} from "../../../ui/UIBase";

class Page extends UIElement {}

// Nothing the UI can render: no toUI, and not a string, a number or an element
class Ledger {
    entries: number[] = [];
}

interface DeckOptions {
    // Mutated in place by add(), so it holds an array whatever the tag wrote
    children?: UIChild[];
}

class Deck extends UIElement<DeckOptions> {
    add(page: Page): void {
        this.options.children!.push(page);
    }
}

// Takes one child, and says so
interface FrameOptions {
    children?: string;
}

class Frame extends UIElement<FrameOptions> {}

declare const ledger: Ledger;
declare const pages: UIChild[];

class Album extends UIElement {
    one(): void {
        // One child is collected into the array the prop holds
        const deck = <Deck><Page/></Deck>;
        deck.add(<Page/>);
    }

    several(): void {
        // As two or more are
        const deck = <Deck><Page/><Page/></Deck>;
        deck.add(<Page/>);
    }

    array(): void {
        // An array written as the single child is the whole prop rather than one entry
        const deck = <Deck>{pages}</Deck>;
        deck.add(<Page/>);
    }

    text(): void {
        // So is lone text
        const deck = <Deck>only me</Deck>;
        deck.add(<Page/>);
    }

    single(): UIChild {
        // A prop that takes one child is checked against it, as TypeScript has it
        return <Frame>titled</Frame>;
    }

    wrongChild(): void {
        // A child the prop can't hold still reports, whether it is alone
        // @ts-expect-error
        const deck = <Deck>{ledger}</Deck>;
        deck.add(<Page/>);
    }

    wrongChildren(): void {
        // ...or in company
        // @ts-expect-error
        const deck = <Deck><Page/>{ledger}</Deck>;
        deck.add(<Page/>);
    }

    wrongSingle(): UIChild {
        // ...or given to a prop that takes one child
        // @ts-expect-error
        return <Frame><Page/></Frame>;
    }
}

export {Album, UI};
