import { useRef, useState } from 'react';

export const useHorizontalMouseScroll = () => {
  const ref = useRef(null);
  const [isDown, setIsDown] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [hasMoved, setHasMoved] = useState(false);

  const onMouseDown = (event) => {
    setIsDown(true);
    setHasMoved(false);
    setStartX(event.pageX);
    setScrollLeft(ref.current.scrollLeft);
  };

  const onMouseLeave = () => setIsDown(false);
  const onMouseUp = () => setIsDown(false);

  const onMouseMove = (event) => {
    if (!isDown) return;

    event.preventDefault();
    const walk = (event.pageX - startX) * 1.5;
    if (Math.abs(walk) > 5) setHasMoved(true);
    ref.current.scrollLeft = scrollLeft - walk;
  };

  const handleChildClick = (event, callback) => {
    if (hasMoved) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    callback();
  };

  return {
    ref,
    props: {
      onMouseDown,
      onMouseLeave,
      onMouseUp,
      onMouseMove,
      style: { cursor: isDown ? 'grabbing' : 'grab' },
    },
    handleChildClick,
  };
};
