function greet(name):
    if (!name):
        return "hello"
    return `hello, ${name}`

const summarize = (items) =>:
    let n = 0
    for (const item of items):
        n += item.length
    return n

class Bag:
    constructor(n):
        this.n = n
    size():
        return this.n

function read(text):
    try:
        if (text === "no"):
            throw new Error("no")
        return text.length
    catch (e):
        return 0

const box = {
    n: 1,
    size():
        return this.n
}

function* seq():
    yield 1
    yield 2

function kind(n):
    switch (n):
        case 2:
            return "two"
        default:
            return "other"

const mark = /^ok$/
const text = `line
${1 + 1}`
if (!mark.test("ok")):
    throw new Error("regex")
if (greet("ada") !== "hello, ada"):
    throw new Error("greet")
if (summarize(["ab", "c"]) !== 3):
    throw new Error("sum")
if (!text.includes("2")):
    throw new Error("template")
if (new Bag(4).size() !== 4):
    throw new Error("class")
if (read("no") !== 0 || read("ab") !== 2):
    throw new Error("try")
if (kind(2) !== "two"):
    throw new Error("switch")
if (box.size() !== 1):
    throw new Error("method")
const step = seq()
if (step.next().value !== 1):
    throw new Error("yield")
const { a: renamed } = { a: 3 }
if (renamed !== 3):
    throw new Error("rename")
console.log("ok")
