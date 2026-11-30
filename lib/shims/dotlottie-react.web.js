const React = require('react');

function DotLottieReact(props) {
	const { dotLottieRefCallback, style } = props || {};
	React.useEffect(() => {
		if (typeof dotLottieRefCallback === 'function') {
			dotLottieRefCallback({
				addEventListener: () => {},
				removeEventListener: () => {},
				play: () => {},
				pause: () => {},
				stop: () => {},
				setFrame: () => {},
				setSegment: () => {},
			});
		}
	}, [dotLottieRefCallback]);
	return React.createElement('div', { style: style || { width: 24, height: 24 } });
}

module.exports = {
	__esModule: true,
	DotLottieReact,
};
