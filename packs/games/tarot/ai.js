export default () => ({ choose({ legal, rng }) { return legal[rng.int(legal.length)].id; } });
